extern crate std;
use crate::{Desk, DeskClient, Error, Outcome, Status, Terms, ANSWER_WINDOW, DAY, LONGEST_HOLD};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal,
};

const VAULT: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/thawdesk_vault.wasm");
const DOLLAR: i128 = 10_000_000;
const START: u64 = 1_800_000_000;

struct World<'a> {
    e: Env,
    desk: DeskClient<'a>,
    token: TokenClient<'a>,
    asset: StellarAssetClient<'a>,
    company: Address,
    shop: Address,
    claimant: Address,
    decider: Address,
}

/// A token with the same switches as USDC on Stellar: freezing on, clawback off.
fn world<'a>() -> World<'a> {
    world_with(&[IssuerFlags::RevocableFlag])
}

/// The same, but the company can also take money back.
fn clawback_world<'a>() -> World<'a> {
    world_with(&[IssuerFlags::RevocableFlag, IssuerFlags::ClawbackEnabledFlag])
}

fn world_with<'a>(flags: &[IssuerFlags]) -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(START);
    let company = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(company.clone());
    flags.iter().for_each(|flag| sac.issuer().set_flag(flag.clone()));
    let wasm = e.deployer().upload_contract_wasm(VAULT);
    let desk = DeskClient::new(&e, &e.register(Desk, (wasm,)));
    let w = World {
        desk,
        token: TokenClient::new(&e, &sac.address()),
        asset: StellarAssetClient::new(&e, &sac.address()),
        company,
        shop: Address::generate(&e),
        claimant: Address::generate(&e),
        decider: Address::generate(&e),
        e,
    };
    w.asset.mint(&w.shop, &(80_000 * DOLLAR));
    w
}

impl World<'_> {
    fn hash(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[n; 32])
    }
    fn freeze(&self, who: &Address) {
        self.asset.set_authorized(who, &false);
    }
    fn open(&self, who: &Address, salt: u8) -> BytesN<32> {
        self.desk.open(&self.token.address, who, &self.hash(salt), &self.hash(9))
    }
    fn terms(&self) -> Terms {
        Terms {
            amount: 50 * DOLLAR,
            until: START + 30 * DAY,
            latest: START + 90 * DAY,
            claimant: self.claimant.clone(),
            decider: self.decider.clone(),
        }
    }
    /// Frozen, opened and settled for $50.
    fn held(&self) -> BytesN<32> {
        self.freeze(&self.shop);
        let id = self.open(&self.shop, 1);
        self.desk.settle(&id, &self.terms());
        id
    }
    fn at(&self, t: u64) {
        self.e.ledger().set_timestamp(t);
    }
    fn dollars(&self, who: &Address) -> i128 {
        self.token.balance(who) / DOLLAR
    }
    fn vault(&self, id: &BytesN<32>) -> Address {
        self.desk.deal(id).vault
    }
}

#[test]
fn a_deal_holds_50_and_frees_79950() {
    let w = world();
    let supplier = Address::generate(&w.e);
    w.freeze(&w.shop);
    assert!(w.token.try_transfer(&w.shop, &supplier, &DOLLAR).is_err());

    let id = w.open(&w.shop, 1);
    w.desk.settle(&id, &w.terms());

    assert_eq!(w.dollars(&w.shop), 79_950);
    assert_eq!(w.dollars(&w.vault(&id)), 50);
    w.token.transfer(&w.shop, &supplier, &(1_000 * DOLLAR));
    assert_eq!(w.asset.admin(), w.company, "the company keeps its own key");
    assert_eq!(w.desk.case(&id).status, Status::Held);
}

#[test]
fn neither_side_can_settle_alone() {
    let w = world();
    w.freeze(&w.shop);
    let (id, terms) = (w.open(&w.shop, 1), w.terms());
    let vault = w.desk.vault_address(&id);
    let args = (id.clone(), terms.clone());
    let unfreeze = MockAuthInvoke {
        contract: &w.token.address,
        fn_name: "set_authorized",
        args: (w.shop.clone(), true).into_val(&w.e),
        sub_invokes: &[],
    };
    let admit = MockAuthInvoke {
        contract: &w.token.address,
        fn_name: "set_authorized",
        args: (vault.clone(), true).into_val(&w.e),
        sub_invokes: &[],
    };
    let pay = MockAuthInvoke {
        contract: &w.token.address,
        fn_name: "transfer",
        args: (w.shop.clone(), vault, terms.amount).into_val(&w.e),
        sub_invokes: &[],
    };
    let company_subs = [unfreeze, admit];
    let shop_subs = [pay];
    let company_call = MockAuthInvoke {
        contract: &w.desk.address,
        fn_name: "settle",
        args: args.clone().into_val(&w.e),
        sub_invokes: &company_subs,
    };
    let shop_call = MockAuthInvoke {
        contract: &w.desk.address,
        fn_name: "settle",
        args: args.into_val(&w.e),
        sub_invokes: &shop_subs,
    };
    let company = MockAuth { address: &w.company, invoke: &company_call };
    let shop = MockAuth { address: &w.shop, invoke: &shop_call };

    w.e.mock_auths(&[shop.clone()]);
    assert!(w.desk.try_settle(&id, &terms).is_err());
    w.e.mock_auths(&[company.clone()]);
    assert!(w.desk.try_settle(&id, &terms).is_err());
    assert!(!w.asset.authorized(&w.shop), "still frozen after both attempts");

    let mut other = terms.clone();
    other.amount += 1;
    w.e.mock_auths(&[shop.clone(), company.clone()]);
    assert!(w.desk.try_settle(&id, &other).is_err(), "signatures cover the exact terms");
    w.e.mock_auths(&[shop, company]);
    w.desk.settle(&id, &terms);
}

#[test]
fn a_case_needs_a_real_freeze() {
    let w = world();
    let try_open =
        |token: &Address, who: &Address| w.desk.try_open(token, who, &w.hash(1), &w.hash(9)).unwrap_err().unwrap();
    assert_eq!(try_open(&w.token.address, &w.shop), Error::NotFrozen);

    let empty = Address::generate(&w.e);
    w.freeze(&empty);
    assert_eq!(try_open(&w.token.address, &empty), Error::NothingFrozen);

    let fake = w.e.register(FakeToken, ());
    assert_eq!(try_open(&fake, &w.shop), Error::NotAStellarAsset);
}

#[contract]
struct FakeToken;
#[contractimpl]
impl FakeToken {
    pub fn authorized(_id: Address) -> bool {
        false
    }
    pub fn balance(_id: Address) -> i128 {
        1_000_000
    }
}

#[test]
fn one_open_case_per_holder_and_token() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    let again = w.desk.try_open(&w.token.address, &w.shop, &w.hash(2), &w.hash(9));
    assert_eq!(again, Err(Ok(Error::AlreadyOpen)));
    w.desk.withdraw(&id);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Withdrawn);
    w.open(&w.shop, 2);
}

#[test]
fn only_the_holder_can_open_their_case() {
    let w = world();
    w.freeze(&w.shop);
    w.e.mock_auths(&[]);
    assert!(w.desk.try_open(&w.token.address, &w.shop, &w.hash(1), &w.hash(9)).is_err());
}

#[test]
fn silence_shows_after_seven_days_and_a_late_answer_stays_late() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.at(START + ANSWER_WINDOW);
    assert!(!w.desk.unanswered(&id));
    w.at(START + ANSWER_WINDOW + 1);
    assert!(w.desk.unanswered(&id));
    w.desk.answer(&id, &w.hash(3));
    assert!(w.desk.unanswered(&id), "answering late does not erase the silence");
    assert_eq!(w.desk.try_answer(&id, &w.hash(4)), Err(Ok(Error::AlreadyAnswered)));
}

#[test]
fn a_company_can_simply_unfreeze() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    assert_eq!(w.desk.try_note_lifted(&id), Err(Ok(Error::StillFrozen)));
    w.asset.set_authorized(&w.shop, &true);
    w.e.mock_auths(&[]);
    w.desk.note_lifted(&id);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Lifted);
}

#[test]
fn a_holder_who_moved_the_money_cannot_settle() {
    let w = world();
    w.token.transfer(&w.shop, &Address::generate(&w.e), &(79_990 * DOLLAR));
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    assert_eq!(w.desk.try_settle(&id, &w.terms()), Err(Ok(Error::BadAmount)));
    assert!(!w.asset.authorized(&w.shop));
}

#[test]
fn bad_terms_are_refused() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    let check = |change: &dyn Fn(&mut Terms), want: Error| {
        let mut t = w.terms();
        change(&mut t);
        assert_eq!(w.desk.try_settle(&id, &t), Err(Ok(want)));
    };
    check(&|t| t.amount = 0, Error::BadAmount);
    check(&|t| t.amount = -1, Error::BadAmount);
    check(&|t| t.until = START, Error::BadDates);
    check(&|t| t.latest = t.until - 1, Error::BadDates);
    check(&|t| t.latest = START + LONGEST_HOLD + 1, Error::BadDates);
    check(&|t| t.decider = w.company.clone(), Error::DeciderNotNeutral);
    check(&|t| t.decider = w.shop.clone(), Error::DeciderNotNeutral);
    check(&|t| t.decider = w.claimant.clone(), Error::DeciderNotNeutral);
}

#[test]
fn after_the_limit_anyone_can_send_the_money_back_once() {
    let w = world();
    let id = w.held();
    w.e.mock_auths(&[]);
    assert_eq!(w.desk.try_release(&id), Err(Ok(Error::TooEarly)));
    w.at(START + 30 * DAY);
    w.desk.release(&id);
    assert_eq!(w.dollars(&w.shop), 80_000);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Expired);
    assert_eq!(w.desk.try_release(&id), Err(Ok(Error::WrongStatus)));
}

#[test]
fn freezing_one_vault_does_not_touch_another_case() {
    let w = world();
    let cafe = Address::generate(&w.e);
    w.asset.mint(&cafe, &(500 * DOLLAR));
    let first = w.held();
    w.freeze(&cafe);
    let second = w.open(&cafe, 1);
    w.desk.settle(&second, &w.terms());
    assert_ne!(w.vault(&first), w.vault(&second));

    w.freeze(&w.vault(&first));
    w.at(START + 30 * DAY);
    assert!(w.desk.try_release(&first).is_err());
    w.desk.release(&second);
    assert_eq!(w.dollars(&cafe), 500);

    w.asset.set_authorized(&w.vault(&first), &true);
    w.desk.release(&first);
    assert_eq!(w.dollars(&w.shop), 80_000, "a blocked release can be tried again");
}

#[test]
fn nobody_can_empty_a_vault_directly() {
    let w = world();
    let id = w.held();
    let vault = crate::VaultClient::new(&w.e, &w.vault(&id));
    w.e.mock_auths(&[]);
    assert!(vault.try_pay(&w.shop, &DOLLAR).is_err());
}

#[test]
fn the_company_can_drop_it_early() {
    let w = world();
    let id = w.held();
    w.desk.drop_claim(&id);
    assert_eq!(w.dollars(&w.shop), 80_000);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Dropped);
}

#[test]
fn the_decider_can_split_but_never_award_more_than_was_held() {
    let w = world();
    let id = w.held();
    assert_eq!(w.desk.try_rule(&id, &(51 * DOLLAR), &w.hash(5)), Err(Ok(Error::BadAmount)));
    assert_eq!(w.desk.try_rule(&id, &-1, &w.hash(5)), Err(Ok(Error::BadAmount)));
    w.desk.rule(&id, &(20 * DOLLAR), &w.hash(5));
    assert_eq!((w.dollars(&w.claimant), w.dollars(&w.shop)), (20, 79_980));
    assert_eq!(w.desk.case(&id).outcome, Outcome::Ruled);
    assert_eq!(w.desk.try_rule(&id, &DOLLAR, &w.hash(5)), Err(Ok(Error::WrongStatus)));
}

#[test]
fn a_ruling_still_pays_the_claimant_if_the_holder_is_frozen_again() {
    let w = world();
    let id = w.held();
    w.freeze(&w.shop);
    w.desk.rule(&id, &(20 * DOLLAR), &w.hash(5));
    assert_eq!(w.dollars(&w.claimant), 20);
    assert_eq!(w.desk.deal(&id).held, 30 * DOLLAR);
    assert_eq!(w.desk.try_drop_claim(&id), Err(Ok(Error::WrongStatus)), "a ruling stays on the record");

    w.asset.set_authorized(&w.shop, &true);
    w.e.mock_auths(&[]);
    w.desk.release(&id);
    assert_eq!(w.dollars(&w.shop), 79_980);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Ruled);
}

#[test]
fn a_closed_case_remembers_the_split_and_the_day_it_ended() {
    let w = world();
    let id = w.held();
    assert_eq!((w.desk.deal(&id).awarded, w.desk.case(&id).closed_at), (0, 0));
    w.at(START + DAY);
    w.desk.rule(&id, &(20 * DOLLAR), &w.hash(5));
    assert_eq!((w.desk.deal(&id).awarded, w.desk.case(&id).closed_at), (20 * DOLLAR, START + DAY));
}

#[test]
fn the_decider_cannot_rule_or_extend_after_the_limit() {
    let w = world();
    let id = w.held();
    w.at(START + 30 * DAY);
    assert_eq!(w.desk.try_rule(&id, &DOLLAR, &w.hash(5)), Err(Ok(Error::TooLate)));
    let later = START + 60 * DAY;
    assert_eq!(w.desk.try_extend(&id, &later, &w.hash(5)), Err(Ok(Error::TooLate)));
}

#[test]
fn an_extension_stops_at_the_agreed_maximum() {
    let w = world();
    let id = w.held();
    let extend = |until: u64| w.desk.try_extend(&id, &until, &w.hash(5));
    assert_eq!(extend(START + 90 * DAY + 1), Err(Ok(Error::BadDates)));
    assert_eq!(extend(START + 30 * DAY), Err(Ok(Error::BadDates)));
    assert!(extend(START + 90 * DAY).is_ok());
    w.at(START + 30 * DAY);
    assert_eq!(w.desk.try_release(&id), Err(Ok(Error::TooEarly)));
    w.at(START + 90 * DAY);
    w.desk.release(&id);
}

#[test]
fn an_ignored_appeal_frees_the_money() {
    let w = world();
    let id = w.held();
    w.desk.appeal(&id, &w.hash(6));
    w.e.mock_auths(&[]);
    w.at(START + ANSWER_WINDOW);
    assert_eq!(w.desk.try_release(&id), Err(Ok(Error::TooEarly)));
    w.at(START + ANSWER_WINDOW + 1);
    w.desk.release(&id);
    assert_eq!(w.dollars(&w.shop), 80_000);
}

#[test]
fn an_answered_appeal_keeps_the_hold_and_cannot_be_repeated_until_extended() {
    let w = world();
    let id = w.held();
    assert_eq!(w.desk.try_reject_appeal(&id, &w.hash(7)), Err(Ok(Error::NoAppeal)));
    w.desk.appeal(&id, &w.hash(6));
    w.desk.reject_appeal(&id, &w.hash(7));
    w.at(START + ANSWER_WINDOW + 1);
    assert_eq!(w.desk.try_release(&id), Err(Ok(Error::TooEarly)));
    assert_eq!(w.desk.try_appeal(&id, &w.hash(6)), Err(Ok(Error::AppealUsed)));
    w.desk.extend(&id, &(START + 60 * DAY), &w.hash(5));
    w.desk.appeal(&id, &w.hash(6));
}

#[test]
fn a_late_answer_cannot_undo_an_ignored_appeal() {
    let w = world();
    let id = w.held();
    w.desk.appeal(&id, &w.hash(6));
    w.at(START + ANSWER_WINDOW + 1);
    assert_eq!(w.desk.try_reject_appeal(&id, &w.hash(7)), Err(Ok(Error::TooLate)));
    let later = START + 60 * DAY;
    assert_eq!(w.desk.try_extend(&id, &later, &w.hash(7)), Err(Ok(Error::TooLate)));
    assert_eq!(w.desk.try_rule(&id, &DOLLAR, &w.hash(7)), Err(Ok(Error::TooLate)));
}

#[test]
fn freezing_again_after_a_deal_goes_on_the_record() {
    let w = world();
    let id = w.held();
    w.e.mock_auths(&[]);
    assert_eq!(w.desk.try_report_refreeze(&id), Err(Ok(Error::NotFrozen)));
    w.e.mock_all_auths();
    w.freeze(&w.shop);
    w.at(START + DAY);
    w.e.mock_auths(&[]);
    w.desk.report_refreeze(&id);
    assert_eq!(w.desk.deal(&id).refrozen_at, START + DAY);
}

#[test]
fn accepting_or_lifting_late_does_not_erase_the_silence() {
    let late = START + ANSWER_WINDOW + 1;
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.at(late);
    w.desk.settle(&id, &w.terms());
    assert!(w.desk.unanswered(&id), "accepted late");

    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.at(late);
    w.asset.set_authorized(&w.shop, &true);
    w.desk.note_lifted(&id);
    assert!(w.desk.unanswered(&id), "lifted late");

    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.at(late);
    w.desk.withdraw(&id);
    assert!(w.desk.unanswered(&id), "withdrawn after waiting too long");
}

#[test]
fn a_deal_made_in_time_never_turns_into_silence() {
    let w = world();
    let id = w.held();
    w.at(START + 29 * DAY);
    assert!(!w.desk.unanswered(&id));
}

#[test]
fn an_old_offer_cannot_be_used_once_the_holder_is_free() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.asset.set_authorized(&w.shop, &true);
    assert_eq!(w.desk.try_settle(&id, &w.terms()), Err(Ok(Error::NotFrozen)));
    assert_eq!(w.dollars(&w.shop), 80_000);
}

#[test]
fn withdrawing_a_case_cancels_the_offers_signed_for_it() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    w.desk.withdraw(&id);
    assert_eq!(w.desk.try_settle(&id, &w.terms()), Err(Ok(Error::WrongStatus)));
    assert_eq!(w.dollars(&w.shop), 80_000);
}

#[test]
fn what_is_left_after_a_clawback_can_still_be_paid_out() {
    let w = clawback_world();
    let id = w.held();
    w.asset.clawback(&w.vault(&id), &(20 * DOLLAR));
    assert_eq!(w.desk.try_rule(&id, &(31 * DOLLAR), &w.hash(5)), Err(Ok(Error::BadAmount)));
    w.at(START + 30 * DAY);
    w.desk.release(&id);
    assert_eq!(w.dollars(&w.shop), 79_980);

    let w = clawback_world();
    let id = w.held();
    w.asset.clawback(&w.vault(&id), &(20 * DOLLAR));
    w.desk.rule(&id, &(10 * DOLLAR), &w.hash(5));
    assert_eq!((w.dollars(&w.claimant), w.dollars(&w.shop)), (10, 79_970));
}

#[test]
fn an_emptied_vault_can_still_be_closed() {
    let w = clawback_world();
    let id = w.held();
    w.asset.clawback(&w.vault(&id), &(50 * DOLLAR));
    w.at(START + 30 * DAY);
    w.desk.release(&id);
    assert_eq!(w.desk.case(&id).outcome, Outcome::Expired);
}

#[test]
fn everyone_in_a_case_can_find_it_without_its_number() {
    let w = world();
    w.freeze(&w.shop);
    let id = w.open(&w.shop, 1);
    let ids = |who: &Address| w.desk.cases_of(who, &0).iter().collect::<std::vec::Vec<_>>();
    assert_eq!(ids(&w.shop), [id.clone()]);
    assert_eq!(ids(&w.token.address), [id.clone()], "the company looks under its token");
    assert!(ids(&w.claimant).is_empty(), "nobody is named until both sides have signed");
    w.desk.settle(&id, &w.terms());
    assert_eq!(ids(&w.claimant), [id.clone()]);
    assert_eq!(ids(&w.decider), [id]);
}

#[test]
fn a_long_list_of_cases_is_read_in_pages_newest_first() {
    let w = world();
    w.freeze(&w.shop);
    let mut opened = std::vec::Vec::new();
    for salt in 0..23 {
        let id = w.open(&w.shop, salt);
        w.desk.withdraw(&id);
        opened.insert(0, id);
    }
    let page = |skip: u32| w.desk.cases_of(&w.shop, &skip).iter().collect::<std::vec::Vec<_>>();
    assert_eq!(page(0), opened[..20]);
    assert_eq!(page(20), opened[20..]);
    assert!(page(23).is_empty());
    assert!(page(u32::MAX).is_empty());
}
