extern crate std;
use crate::{Error, Switch, SwitchClient, Terms, DAY, LONGEST_FREEZE};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal,
};

/// The compiled desk, exactly as deployed.
mod desk {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/thawdesk_desk.wasm");
}
use desk::{Client as DeskClient, Status};

const VAULT: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/thawdesk_vault.wasm");
const START: u64 = 1_800_000_000;

struct World<'a> {
    e: Env,
    switch: SwitchClient<'a>,
    desk: DeskClient<'a>,
    token: TokenClient<'a>,
    asset: StellarAssetClient<'a>,
    company: Address,
    shop: Address,
}

/// A company that has handed its token's freeze button to the switch.
fn world<'a>() -> World<'a> {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_timestamp(START);
    let (company, shop) = (Address::generate(&e), Address::generate(&e));
    let sac = e.register_stellar_asset_contract_v2(company.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = StellarAssetClient::new(&e, &sac.address());
    asset.mint(&shop, &1_000);
    let switch = e.register(Switch, (sac.address(), company.clone(), 30 * DAY));
    asset.set_admin(&switch);
    let vault = e.deployer().upload_contract_wasm(VAULT);
    World {
        switch: SwitchClient::new(&e, &switch),
        desk: DeskClient::new(&e, &e.register(desk::WASM, (vault,))),
        token: TokenClient::new(&e, &sac.address()),
        asset,
        company,
        shop,
        e,
    }
}

impl World<'_> {
    fn hash(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[n; 32])
    }
    fn freeze(&self) {
        self.switch.freeze(&self.shop, &(START + 10 * DAY), &self.hash(1));
    }
    fn open(&self) -> BytesN<32> {
        self.desk.open(&self.token.address, &self.shop, &self.hash(2), &self.hash(3))
    }
    fn terms(&self) -> Terms {
        Terms {
            amount: 50,
            until: START + 5 * DAY,
            latest: START + 9 * DAY,
            claimant: Address::generate(&self.e),
            decider: Address::generate(&self.e),
        }
    }
    fn is_frozen(&self) -> bool {
        !self.asset.authorized(&self.shop)
    }
}

#[test]
fn a_freeze_needs_an_end_date_within_the_companys_limit() {
    let w = world();
    for until in [START, START - 1, START + 30 * DAY + 1] {
        assert_eq!(w.switch.try_freeze(&w.shop, &until, &w.hash(1)), Err(Ok(Error::BadDates)));
    }
    assert!(!w.is_frozen());
    w.switch.freeze(&w.shop, &(START + 30 * DAY), &w.hash(1));
    assert!(w.is_frozen());
    assert_eq!(w.switch.freeze_of(&w.shop).unwrap().reason, w.hash(1));
}

#[test]
fn a_forgotten_freeze_can_be_ended_by_anyone_but_not_early() {
    let w = world();
    w.freeze();
    w.e.set_auths(&[]);
    w.e.ledger().set_timestamp(START + 10 * DAY - 1);
    assert_eq!(w.switch.try_expire(&w.shop), Err(Ok(Error::TooEarly)));
    w.e.ledger().set_timestamp(START + 10 * DAY);
    w.switch.expire(&w.shop);
    assert!(!w.is_frozen());
    assert_eq!(w.switch.try_expire(&w.shop), Err(Ok(Error::NotFrozenHere)));
}

#[test]
fn only_the_company_can_freeze_or_lift() {
    let w = world();
    w.freeze();
    w.e.set_auths(&[]);
    assert!(w.switch.try_lift(&w.shop).is_err());
    assert!(w.switch.try_freeze(&Address::generate(&w.e), &(START + DAY), &w.hash(1)).is_err());
    assert!(w.switch.try_change_company(&Address::generate(&w.e)).is_err());
    assert!(w.asset.try_set_authorized(&w.shop, &true).is_err());
    assert!(w.is_frozen());
}

#[test]
fn renewing_a_freeze_is_counted() {
    let w = world();
    w.freeze();
    assert_eq!(w.switch.try_freeze(&w.shop, &(START + 20 * DAY), &w.hash(1)), Err(Ok(Error::AlreadyFrozen)));
    w.switch.lift(&w.shop);
    assert!(!w.is_frozen());
    w.freeze();
    assert_eq!(w.switch.freeze_of(&w.shop).unwrap().times, 2);
}

/// Uses exact signatures. Each side signs only its own part, and the desk gets
/// no more power over the token than this one case needs.
#[test]
fn a_deal_works_with_one_company_signature() {
    let w = world();
    w.freeze();
    let (id, terms) = (w.open(), w.terms());
    let vault = w.desk.vault_address(&id);
    let settle_args = (id.clone(), terms.clone()).into_val(&w.e);
    let accept_args = (w.desk.address.clone(), id.clone(), w.shop.clone(), terms.clone()).into_val(&w.e);
    let company =
        MockAuthInvoke { contract: &w.switch.address, fn_name: "accept", args: accept_args, sub_invokes: &[] };
    let pay = [MockAuthInvoke {
        contract: &w.token.address,
        fn_name: "transfer",
        args: (w.shop.clone(), vault.clone(), 50i128).into_val(&w.e),
        sub_invokes: &[],
    }];
    let shop = MockAuthInvoke { contract: &w.desk.address, fn_name: "settle", args: settle_args, sub_invokes: &pay };

    w.e.mock_auths(&[MockAuth { address: &w.company, invoke: &company }]);
    assert!(w.switch.try_accept(&w.desk.address, &id, &w.shop, &terms).is_err(), "the holder must sign too");
    w.e.mock_auths(&[MockAuth { address: &w.shop, invoke: &shop }]);
    assert!(w.switch.try_accept(&w.desk.address, &id, &w.shop, &terms).is_err(), "the company must sign too");

    w.e.mock_auths(&[MockAuth { address: &w.company, invoke: &company }, MockAuth { address: &w.shop, invoke: &shop }]);
    assert_eq!(w.switch.accept(&w.desk.address, &id, &w.shop, &terms), vault);
    assert_eq!((w.token.balance(&w.shop), w.token.balance(&vault)), (950, 50));
    assert!(!w.is_frozen());
    assert!(!w.switch.freeze_of(&w.shop).unwrap().active);
}

#[test]
fn the_company_cannot_be_the_decider_even_behind_the_switch() {
    let w = world();
    w.freeze();
    let id = w.open();
    let terms = Terms { decider: w.company.clone(), ..w.terms() };
    assert_eq!(w.switch.try_accept(&w.desk.address, &id, &w.shop, &terms), Err(Ok(Error::DeciderNotNeutral)));
}

#[test]
fn the_company_can_answer_and_drop_through_the_switch() {
    let w = world();
    // The holder signs for the desk, which is one call below the switch.
    w.e.mock_all_auths_allowing_non_root_auth();
    w.freeze();
    let id = w.open();
    w.switch.answer(&w.desk.address, &id, &w.hash(4));
    assert_eq!(w.desk.case(&id).answered_at, START);
    w.switch.accept(&w.desk.address, &id, &w.shop, &w.terms());
    w.switch.drop_claim(&w.desk.address, &id);
    assert_eq!(w.desk.case(&id).status, Status::Closed);
    assert_eq!(w.token.balance(&w.shop), 1_000);
}

#[test]
fn a_new_company_key_replaces_the_old_one() {
    let w = world();
    let new = Address::generate(&w.e);
    w.switch.change_company(&new);
    assert_eq!(w.switch.rules().company, new);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn a_limit_above_180_days_is_refused() {
    let e = Env::default();
    let any = Address::generate(&e);
    e.register(Switch, (any.clone(), any, LONGEST_FREEZE + 1));
}

/// A desk the company wrote itself. It says a deal was made and does nothing.
#[contract]
struct FakeDesk;
#[contractimpl]
impl FakeDesk {
    pub fn vault_address(e: Env, _id: BytesN<32>) -> Address {
        e.current_contract_address()
    }
    pub fn settle(e: Env, _id: BytesN<32>, _terms: Terms) -> Address {
        e.current_contract_address()
    }
}

#[test]
fn a_fake_desk_cannot_turn_a_timed_freeze_into_a_lasting_one() {
    let w = world();
    w.freeze();
    let fake = w.e.register(FakeDesk, ());
    assert_eq!(w.switch.try_accept(&fake, &w.hash(1), &w.shop, &w.terms()), Err(Ok(Error::StillFrozen)));
    assert!(w.switch.freeze_of(&w.shop).unwrap().active);
    w.e.ledger().set_timestamp(START + 10 * DAY);
    w.switch.expire(&w.shop);
    assert!(!w.is_frozen());
}

#[test]
fn the_company_can_still_issue_its_token_behind_the_switch() {
    let w = world();
    assert!(w.asset.try_mint(&w.shop, &5).is_ok(), "mocked signatures reach the token");
    w.switch.mint(&w.shop, &7);
    assert_eq!(w.token.balance(&w.shop), 1_012);
    w.e.set_auths(&[]);
    assert!(w.switch.try_mint(&w.shop, &7).is_err());
    assert!(w.asset.try_mint(&w.shop, &7).is_err());
}
