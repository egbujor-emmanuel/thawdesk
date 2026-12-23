#![no_std]
//! A freeze switch that cannot be left on.
//!
//! A company that opts in makes this contract its token's admin. From then on
//! a freeze made here needs an end date and a reason on record, and once the
//! date passes anyone can lift it. Accepting a Thawdesk offer still takes one
//! signature from the company.
//!
//! The company's issuing account keeps Stellar's own freeze power. The rules
//! here bind the company fully only after it locks that account.

#[cfg(test)]
mod test;

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::StellarAssetClient,
    vec, Address, BytesN, Env, IntoVal, Symbol, Vec,
};

const DAY: u64 = 86_400;
/// No company may set its own limit higher than this.
pub const LONGEST_FREEZE: u64 = 180 * DAY;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    pub token: Address,
    pub company: Address,
    /// The longest a single freeze may last, in seconds.
    pub longest: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Freeze {
    pub from: u64,
    pub until: u64,
    /// SHA-256 of the reason. The text stays off-chain.
    pub reason: BytesN<32>,
    /// False once it was lifted or a deal was signed.
    pub active: bool,
    /// How many times this holder has been frozen here, this time included.
    pub times: u32,
}

/// The same terms the desk uses. The tests run against the real desk, so any
/// difference between the two fails there.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub amount: i128,
    pub until: u64,
    pub latest: u64,
    pub claimant: Address,
    pub decider: Address,
}

#[contractclient(name = "DeskClient")]
pub trait DeskInterface {
    fn answer(e: Env, id: BytesN<32>, reason: BytesN<32>);
    fn settle(e: Env, id: BytesN<32>, terms: Terms) -> Address;
    fn drop_claim(e: Env, id: BytesN<32>);
    fn vault_address(e: Env, id: BytesN<32>) -> Address;
}

#[contracttype]
enum Key {
    Rules,
    Freeze(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The limit must be more than zero and no more than 180 days.
    BadLimit = 1,
    /// A freeze must end in the future, within the company's own limit.
    BadDates = 2,
    /// End the current freeze before starting another.
    AlreadyFrozen = 3,
    NotFrozenHere = 4,
    /// The end date has not come yet.
    TooEarly = 5,
    /// The company cannot decide its own dispute.
    DeciderNotNeutral = 6,
    /// The desk named in the call did not unfreeze the holder.
    StillFrozen = 7,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Frozen {
    #[topic]
    pub holder: Address,
    pub until: u64,
    pub reason: BytesN<32>,
    pub times: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Thawed {
    #[topic]
    pub holder: Address,
    /// True if the end date passed. False if the company lifted it itself.
    pub expired: bool,
}

#[contract]
pub struct Switch;

#[contractimpl]
impl Switch {
    pub fn __constructor(e: Env, token: Address, company: Address, longest: u64) -> Result<(), Error> {
        if longest == 0 || longest > LONGEST_FREEZE {
            return Err(Error::BadLimit);
        }
        e.storage().instance().set(&Key::Rules, &Rules { token, company, longest });
        Ok(())
    }

    /// Freezes a holder until a date, with a reason on record.
    pub fn freeze(e: Env, holder: Address, until: u64, reason: BytesN<32>) -> Result<(), Error> {
        let rules = signed_by_company(&e);
        let now = e.ledger().timestamp();
        if until <= now || until > now + rules.longest {
            return Err(Error::BadDates);
        }
        let last = find(&e, &holder);
        if last.as_ref().is_some_and(|f| f.active) {
            return Err(Error::AlreadyFrozen);
        }
        let times = last.map_or(1, |f| f.times + 1);
        save(&e, &holder, &Freeze { from: now, until, reason: reason.clone(), active: true, times });
        StellarAssetClient::new(&e, &rules.token).set_authorized(&holder, &false);
        Frozen { holder, until, reason, times }.publish(&e);
        Ok(())
    }

    /// The company lifts a freeze early. Also works on holders frozen before
    /// the company adopted this switch.
    pub fn lift(e: Env, holder: Address) {
        signed_by_company(&e);
        end(&e, &holder);
        thaw(&e, &holder, false);
    }

    /// Anyone can end a freeze once its date has passed.
    pub fn expire(e: Env, holder: Address) -> Result<(), Error> {
        let freeze = find(&e, &holder).filter(|f| f.active).ok_or(Error::NotFrozenHere)?;
        if e.ledger().timestamp() < freeze.until {
            return Err(Error::TooEarly);
        }
        end(&e, &holder);
        thaw(&e, &holder, true);
        Ok(())
    }

    /// Accepts a holder's Thawdesk offer. The desk may unfreeze only this
    /// holder and admit only this case's vault, and nothing else.
    pub fn accept(e: Env, desk: Address, id: BytesN<32>, holder: Address, terms: Terms) -> Result<Address, Error> {
        let rules = signed_by_company(&e);
        if terms.decider == rules.company {
            return Err(Error::DeciderNotNeutral);
        }
        end(&e, &holder);
        let desk = DeskClient::new(&e, &desk);
        let vault = desk.vault_address(&id);
        e.authorize_as_current_contract(vec![
            &e,
            may_hold(&e, &rules.token, &holder),
            may_hold(&e, &rules.token, &vault),
        ]);
        let vault = desk.settle(&id, &terms);
        // The caller chooses the desk, so its word is not enough.
        if !StellarAssetClient::new(&e, &rules.token).authorized(&holder) {
            return Err(Error::StillFrozen);
        }
        Ok(vault)
    }

    /// Issues more of the token, so the company can lock its issuing account
    /// and stay in business. There is deliberately no way to take money back.
    pub fn mint(e: Env, to: Address, amount: i128) {
        let rules = signed_by_company(&e);
        StellarAssetClient::new(&e, &rules.token).mint(&to, &amount);
    }

    /// Answers a case without a deal.
    pub fn answer(e: Env, desk: Address, id: BytesN<32>, reason: BytesN<32>) {
        signed_by_company(&e);
        DeskClient::new(&e, &desk).answer(&id, &reason);
    }

    /// Gives up a claim, which sends the held money back.
    pub fn drop_claim(e: Env, desk: Address, id: BytesN<32>) {
        signed_by_company(&e);
        DeskClient::new(&e, &desk).drop_claim(&id);
    }

    /// Moves the company's role to a new key. Both keys must sign.
    pub fn change_company(e: Env, company: Address) {
        let rules = signed_by_company(&e);
        company.require_auth();
        e.storage().instance().set(&Key::Rules, &Rules { company, ..rules });
    }

    pub fn rules(e: Env) -> Rules {
        e.storage().instance().get(&Key::Rules).unwrap()
    }

    /// The latest freeze of this holder, active or not.
    pub fn freeze_of(e: Env, holder: Address) -> Option<Freeze> {
        find(&e, &holder)
    }
}

fn signed_by_company(e: &Env) -> Rules {
    let rules: Rules = e.storage().instance().get(&Key::Rules).unwrap();
    rules.company.require_auth();
    rules
}

fn find(e: &Env, holder: &Address) -> Option<Freeze> {
    e.storage().persistent().get(&Key::Freeze(holder.clone()))
}

fn save(e: &Env, holder: &Address, freeze: &Freeze) {
    e.storage().persistent().set(&Key::Freeze(holder.clone()), freeze);
}

fn end(e: &Env, holder: &Address) {
    if let Some(freeze) = find(e, holder) {
        save(e, holder, &Freeze { active: false, ..freeze });
    }
}

fn thaw(e: &Env, holder: &Address, expired: bool) {
    let rules: Rules = e.storage().instance().get(&Key::Rules).unwrap();
    StellarAssetClient::new(e, &rules.token).set_authorized(holder, &true);
    Thawed { holder: holder.clone(), expired }.publish(e);
}

/// Permission for one unfreeze, usable only inside the next call.
fn may_hold(e: &Env, token: &Address, who: &Address) -> InvokerContractAuthEntry {
    InvokerContractAuthEntry::Contract(SubContractInvocation {
        context: ContractContext {
            contract: token.clone(),
            fn_name: Symbol::new(e, "set_authorized"),
            args: (who.clone(), true).into_val(e),
        },
        sub_invocations: Vec::new(e),
    })
}
