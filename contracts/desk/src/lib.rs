#![no_std]
//! Thawdesk: free frozen money except the part in dispute.
//!
//! A frozen holder opens a case without anyone's permission. If the token
//! company agrees, both sign one transaction that unfreezes the holder and
//! moves only the disputed amount into that case's own vault. The hold ends on
//! its own at the agreed time.
//!
//! The desk never becomes the token's admin and never needs clawback.

mod events;
#[cfg(test)]
mod test;
mod types;

pub use types::*;

use soroban_sdk::{
    contract, contractclient, contractimpl,
    token::{StellarAssetClient, TokenClient},
    xdr::ToXdr,
    Address, BytesN, ContractExecutable, Env, Executable, Vec,
};

#[contractclient(name = "VaultClient")]
pub trait VaultInterface {
    fn pay(e: Env, to: Address, amount: i128);
}

#[contract]
pub struct Desk;

#[contractimpl]
impl Desk {
    pub fn __constructor(e: Env, vault_wasm: BytesN<32>) {
        e.storage().instance().set(&Key::VaultWasm, &vault_wasm);
    }

    /// The holder opens a case. The freeze is checked on-chain, never taken on
    /// trust. The id depends only on the inputs, so it is known in advance and
    /// two people opening cases at once cannot collide.
    pub fn open(
        e: Env,
        token: Address,
        holder: Address,
        salt: BytesN<32>,
        statement: BytesN<32>,
    ) -> Result<BytesN<32>, Error> {
        holder.require_auth();
        if token.executable() != Some(Executable::StellarAsset) {
            return Err(Error::NotAStellarAsset);
        }
        if !is_frozen(&e, &token, &holder) {
            return Err(Error::NotFrozen);
        }
        let frozen_balance = TokenClient::new(&e, &token).balance(&holder);
        if frozen_balance <= 0 {
            return Err(Error::NothingFrozen);
        }
        let active = Key::Active(token.clone(), holder.clone());
        let id = Self::case_id(e.clone(), token.clone(), holder.clone(), salt);
        if e.storage().persistent().has(&active) || e.storage().persistent().has(&Key::Case(id.clone())) {
            return Err(Error::AlreadyOpen);
        }
        e.storage().persistent().set(&active, &id);
        save(
            &e,
            &id,
            &Case {
                token: token.clone(),
                holder: holder.clone(),
                status: Status::Open,
                outcome: Outcome::Pending,
                statement: statement.clone(),
                frozen_balance,
                opened_at: e.ledger().timestamp(),
                answered_at: 0,
                settled_at: 0,
                closed_at: 0,
            },
        );
        list(&e, &holder, &id);
        list(&e, &token, &id);
        events::Opened { token, holder, id: id.clone(), statement, frozen_balance }.publish(&e);
        Ok(id)
    }

    /// The company gives its reason. Only the hash is stored.
    pub fn answer(e: Env, id: BytesN<32>, reason: BytesN<32>) -> Result<(), Error> {
        let mut case = load(&e, &id, Status::Open)?;
        company(&e, &case).require_auth();
        if case.answered_at != 0 {
            return Err(Error::AlreadyAnswered);
        }
        case.answered_at = e.ledger().timestamp();
        save(&e, &id, &case);
        events::Answered { id, reason }.publish(&e);
        Ok(())
    }

    /// Both sides sign the same terms. In one transaction the holder is
    /// unfrozen and only `terms.amount` moves into this case's own vault.
    pub fn settle(e: Env, id: BytesN<32>, terms: Terms) -> Result<Address, Error> {
        let mut case = load(&e, &id, Status::Open)?;
        let company = company(&e, &case);
        company.require_auth();
        case.holder.require_auth();
        // An offer signed during a freeze is not a way to hold money after it.
        if !is_frozen(&e, &case.token, &case.holder) {
            return Err(Error::NotFrozen);
        }
        check_terms(&e, &case, &company, &terms)?;

        let vault_wasm: BytesN<32> = e.storage().instance().get(&Key::VaultWasm).unwrap();
        let vault = e
            .deployer()
            .with_current_contract(id.clone())
            .deploy_contract(ContractExecutable::Wasm(vault_wasm), (e.current_contract_address(), case.token.clone()));

        let asset = StellarAssetClient::new(&e, &case.token);
        asset.set_authorized(&case.holder, &true);
        // Needed for tokens whose holders must be approved first.
        asset.set_authorized(&vault, &true);
        let token = TokenClient::new(&e, &case.token);
        let before = token.balance(&case.holder);
        token.transfer(&case.holder, &vault, &terms.amount);

        stop_waiting(&e, &mut case);
        case.status = Status::Held;
        save(&e, &id, &case);
        save_deal(
            &e,
            &id,
            &Deal {
                terms: terms.clone(),
                vault: vault.clone(),
                held: terms.amount,
                appealed_at: 0,
                appeal_used: false,
                refrozen_at: 0,
                awarded: 0,
            },
        );
        list(&e, &terms.claimant, &id);
        list(&e, &terms.decider, &id);
        events::Settled {
            id,
            vault: vault.clone(),
            held: terms.amount,
            freed: before - terms.amount,
            until: terms.until,
        }
        .publish(&e);
        Ok(vault)
    }

    /// The holder closes their own case before any deal.
    pub fn withdraw(e: Env, id: BytesN<32>) -> Result<(), Error> {
        let mut case = load(&e, &id, Status::Open)?;
        case.holder.require_auth();
        stop_waiting(&e, &mut case);
        close(&e, &id, &mut case, Outcome::Withdrawn);
        Ok(())
    }

    /// Anyone, the company included, can record that the holder was unfrozen
    /// without a deal. The record shows when it was reported.
    pub fn note_lifted(e: Env, id: BytesN<32>) -> Result<(), Error> {
        let mut case = load(&e, &id, Status::Open)?;
        if is_frozen(&e, &case.token, &case.holder) {
            return Err(Error::StillFrozen);
        }
        stop_waiting(&e, &mut case);
        close(&e, &id, &mut case, Outcome::Lifted);
        Ok(())
    }

    /// Sends the held money back. Anyone may call it once the limit has passed
    /// or an appeal has gone unanswered. If the token blocks the payment, the
    /// call fails and can be tried again later.
    pub fn release(e: Env, id: BytesN<32>) -> Result<(), Error> {
        let (mut case, mut deal) = load_held(&e, &id)?;
        let ruled = case.outcome == Outcome::Ruled;
        if !ruled && !hold_is_over(&e, &deal) {
            return Err(Error::TooEarly);
        }
        let outcome = if ruled { Outcome::Ruled } else { Outcome::Expired };
        return_held(&e, &id, &mut case, &mut deal, outcome);
        Ok(())
    }

    /// The company gives up its claim early.
    pub fn drop_claim(e: Env, id: BytesN<32>) -> Result<(), Error> {
        let (mut case, mut deal) = load_held(&e, &id)?;
        company(&e, &case).require_auth();
        if case.outcome == Outcome::Ruled {
            return Err(Error::WrongStatus);
        }
        return_held(&e, &id, &mut case, &mut deal, Outcome::Dropped);
        Ok(())
    }

    /// The decider awards part or all of the held money to the claimant. The
    /// rest goes back to the holder.
    pub fn rule(e: Env, id: BytesN<32>, to_claimant: i128, reason: BytesN<32>) -> Result<(), Error> {
        let (mut case, mut deal) = load_for_decider(&e, &id)?;
        if to_claimant < 0 || to_claimant > deal.held.min(in_vault(&e, &case, &deal)) {
            return Err(Error::BadAmount);
        }
        let vault = VaultClient::new(&e, &deal.vault);
        deal.held = in_vault(&e, &case, &deal) - to_claimant;
        deal.awarded = to_claimant;
        deal.appealed_at = 0;
        case.outcome = Outcome::Ruled;
        save(&e, &id, &case);
        save_deal(&e, &id, &deal);
        if to_claimant > 0 {
            vault.pay(&deal.terms.claimant, &to_claimant);
        }
        events::RuledOn { id: id.clone(), to_claimant, reason }.publish(&e);

        // If the holder cannot be paid now, the rest stays ready for `release`.
        if deal.held == 0 || matches!(vault.try_pay(&case.holder, &deal.held), Ok(Ok(()))) {
            deal.held = 0;
            save_deal(&e, &id, &deal);
            close(&e, &id, &mut case, Outcome::Ruled);
        }
        Ok(())
    }

    /// The decider holds the money for longer, never past `terms.latest`.
    pub fn extend(e: Env, id: BytesN<32>, until: u64, reason: BytesN<32>) -> Result<(), Error> {
        let (_, mut deal) = load_for_decider(&e, &id)?;
        if until <= deal.terms.until || until > deal.terms.latest {
            return Err(Error::BadDates);
        }
        deal.terms.until = until;
        deal.appealed_at = 0;
        deal.appeal_used = false;
        save_deal(&e, &id, &deal);
        events::Extended { id, until, reason }.publish(&e);
        Ok(())
    }

    /// The holder asks the decider to look again. Silence frees the money.
    pub fn appeal(e: Env, id: BytesN<32>, grounds: BytesN<32>) -> Result<(), Error> {
        let (case, mut deal) = load_held(&e, &id)?;
        case.holder.require_auth();
        if case.outcome == Outcome::Ruled || hold_is_over(&e, &deal) {
            return Err(Error::TooLate);
        }
        if deal.appeal_used {
            return Err(Error::AppealUsed);
        }
        deal.appealed_at = e.ledger().timestamp();
        deal.appeal_used = true;
        save_deal(&e, &id, &deal);
        events::Appealed { id, grounds }.publish(&e);
        Ok(())
    }

    /// The decider answers an appeal by keeping the hold as it is.
    pub fn reject_appeal(e: Env, id: BytesN<32>, reason: BytesN<32>) -> Result<(), Error> {
        let (_, mut deal) = load_for_decider(&e, &id)?;
        if deal.appealed_at == 0 {
            return Err(Error::NoAppeal);
        }
        deal.appealed_at = 0;
        save_deal(&e, &id, &deal);
        events::AppealRejected { id, reason }.publish(&e);
        Ok(())
    }

    /// Anyone can put it on the record that a settled holder is frozen again.
    /// The first report stands.
    pub fn report_refreeze(e: Env, id: BytesN<32>) -> Result<(), Error> {
        let case = get(&e, &id)?;
        let mut deal = get_deal(&e, &id)?;
        if deal.refrozen_at != 0 {
            return Err(Error::WrongStatus);
        }
        if !is_frozen(&e, &case.token, &case.holder) {
            return Err(Error::NotFrozen);
        }
        deal.refrozen_at = e.ledger().timestamp();
        save_deal(&e, &id, &deal);
        events::FrozenAgain { id, at: deal.refrozen_at }.publish(&e);
        Ok(())
    }

    pub fn deal(e: Env, id: BytesN<32>) -> Result<Deal, Error> {
        get_deal(&e, &id)
    }

    pub fn case(e: Env, id: BytesN<32>) -> Result<Case, Error> {
        get(&e, &id)
    }

    pub fn active_case(e: Env, token: Address, holder: Address) -> Option<BytesN<32>> {
        e.storage().persistent().get(&Key::Active(token, holder))
    }

    /// The cases that name this address, newest first, a page at a time.
    /// Holders, claimants and deciders use their own address. A company uses
    /// its token's. Stellar's servers forget events after a week, but a hold
    /// can last 180 days, so the list has to live here.
    pub fn cases_of(e: Env, who: Address, skip: u32) -> Vec<BytesN<32>> {
        let left = count(&e, &who).saturating_sub(skip);
        let mut page = Vec::new(&e);
        for n in (left.saturating_sub(PAGE)..left).rev() {
            page.push_back(e.storage().persistent().get(&Key::Listed(who.clone(), n)).unwrap());
        }
        page
    }

    /// True if the company neither answered nor ended the freeze within the
    /// window. Doing either later does not change it back.
    pub fn unanswered(e: Env, id: BytesN<32>) -> Result<bool, Error> {
        let case = get(&e, &id)?;
        let waited_until = match (case.answered_at, case.settled_at) {
            (0, 0) => e.ledger().timestamp(),
            (0, settled_at) => settled_at,
            (answered_at, _) => answered_at,
        };
        Ok(waited_until > case.opened_at + ANSWER_WINDOW)
    }

    pub fn case_id(e: Env, token: Address, holder: Address, salt: BytesN<32>) -> BytesN<32> {
        e.crypto().sha256(&(token, holder, salt).to_xdr(&e)).into()
    }

    /// Where a case's money will be held. Known before the vault exists, so the
    /// holder can sign for it.
    pub fn vault_address(e: Env, id: BytesN<32>) -> Address {
        e.deployer().with_current_contract(id).deployed_address()
    }
}

fn is_frozen(e: &Env, token: &Address, holder: &Address) -> bool {
    matches!(StellarAssetClient::new(e, token).try_authorized(holder), Ok(Ok(false)))
}

fn company(e: &Env, case: &Case) -> Address {
    StellarAssetClient::new(e, &case.token).admin()
}

fn check_terms(e: &Env, case: &Case, company: &Address, t: &Terms) -> Result<(), Error> {
    let now = e.ledger().timestamp();
    if t.amount <= 0 || t.amount > TokenClient::new(e, &case.token).balance(&case.holder) {
        return Err(Error::BadAmount);
    }
    if t.until <= now || t.latest < t.until || t.latest > now + LONGEST_HOLD {
        return Err(Error::BadDates);
    }
    if t.decider == *company || t.decider == case.holder || t.decider == t.claimant {
        return Err(Error::DeciderNotNeutral);
    }
    Ok(())
}

fn hold_is_over(e: &Env, deal: &Deal) -> bool {
    let now = e.ledger().timestamp();
    let ignored = deal.appealed_at != 0 && now > deal.appealed_at + ANSWER_WINDOW;
    now >= deal.terms.until || ignored
}

fn get(e: &Env, id: &BytesN<32>) -> Result<Case, Error> {
    e.storage().persistent().get(&Key::Case(id.clone())).ok_or(Error::NoSuchCase)
}

fn get_deal(e: &Env, id: &BytesN<32>) -> Result<Deal, Error> {
    e.storage().persistent().get(&Key::Deal(id.clone())).ok_or(Error::NoDeal)
}

fn load(e: &Env, id: &BytesN<32>, want: Status) -> Result<Case, Error> {
    let case = get(e, id)?;
    if case.status != want {
        return Err(Error::WrongStatus);
    }
    Ok(case)
}

fn load_held(e: &Env, id: &BytesN<32>) -> Result<(Case, Deal), Error> {
    Ok((load(e, id, Status::Held)?, get_deal(e, id)?))
}

/// A live hold, with the decider's signature. Once the hold is over the
/// decider has no more say.
fn load_for_decider(e: &Env, id: &BytesN<32>) -> Result<(Case, Deal), Error> {
    let (case, deal) = load_held(e, id)?;
    deal.terms.decider.require_auth();
    if case.outcome == Outcome::Ruled {
        return Err(Error::WrongStatus);
    }
    if hold_is_over(e, &deal) {
        return Err(Error::TooLate);
    }
    Ok((case, deal))
}

fn count(e: &Env, who: &Address) -> u32 {
    e.storage().persistent().get(&Key::Count(who.clone())).unwrap_or(0)
}

/// One entry per case, so a long list never makes the next case dearer.
fn list(e: &Env, who: &Address, id: &BytesN<32>) {
    let n = count(e, who);
    e.storage().persistent().set(&Key::Listed(who.clone(), n), id);
    e.storage().persistent().set(&Key::Count(who.clone()), &(n + 1));
}

fn save(e: &Env, id: &BytesN<32>, case: &Case) {
    e.storage().persistent().set(&Key::Case(id.clone()), case);
}

fn save_deal(e: &Env, id: &BytesN<32>, deal: &Deal) {
    e.storage().persistent().set(&Key::Deal(id.clone()), deal);
}

/// The company no longer owes this case an answer, and the holder may open
/// another.
fn stop_waiting(e: &Env, case: &mut Case) {
    case.settled_at = e.ledger().timestamp();
    e.storage().persistent().remove(&Key::Active(case.token.clone(), case.holder.clone()));
}

/// What the vault really holds. It can differ from the agreed amount if the
/// company took some back, or if someone sent money there directly.
fn in_vault(e: &Env, case: &Case, deal: &Deal) -> i128 {
    TokenClient::new(e, &case.token).balance(&deal.vault)
}

fn return_held(e: &Env, id: &BytesN<32>, case: &mut Case, deal: &mut Deal, outcome: Outcome) {
    let amount = in_vault(e, case, deal);
    deal.held = 0;
    save_deal(e, id, deal);
    close(e, id, case, outcome);
    if amount > 0 {
        VaultClient::new(e, &deal.vault).pay(&case.holder, &amount);
    }
}

fn close(e: &Env, id: &BytesN<32>, case: &mut Case, outcome: Outcome) {
    case.status = Status::Closed;
    case.closed_at = e.ledger().timestamp();
    case.outcome = outcome.clone();
    save(e, id, case);
    events::ClosedCase { id: id.clone(), outcome }.publish(e);
}
