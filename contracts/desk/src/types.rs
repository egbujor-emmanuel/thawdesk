use soroban_sdk::{contracterror, contracttype, Address, BytesN};

pub const DAY: u64 = 86_400;
/// How long a company has to answer a new case, and a decider an appeal.
pub const ANSWER_WINDOW: u64 = 7 * DAY;
/// No deal may hold money for longer than this, extensions included.
pub const LONGEST_HOLD: u64 = 180 * DAY;
/// How many cases `cases_of` returns at once.
pub const PAGE: u32 = 20;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// The holder is frozen and has asked for a deal.
    Open,
    /// The deal is signed. Only the disputed amount is held.
    Held,
    /// Nothing is held.
    Closed,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Outcome {
    Pending,
    /// The holder withdrew the case.
    Withdrawn,
    /// The company unfroze the holder without a deal.
    Lifted,
    /// The time limit passed, or an appeal went unanswered.
    Expired,
    /// The company gave the held money back early.
    Dropped,
    /// The decider ruled.
    Ruled,
}

/// What both sides sign.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    /// The disputed amount. Everything else is freed.
    pub amount: i128,
    /// When the held money goes back if nobody rules.
    pub until: u64,
    /// The furthest the decider may ever extend `until`.
    pub latest: u64,
    /// Who the decider may award money to.
    pub claimant: Address,
    /// The neutral person both sides chose.
    pub decider: Address,
}

/// What the holder claims, and how it ended.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Case {
    pub token: Address,
    pub holder: Address,
    pub status: Status,
    pub outcome: Outcome,
    /// SHA-256 of the holder's statement. The text itself stays off-chain.
    pub statement: BytesN<32>,
    pub frozen_balance: i128,
    pub opened_at: u64,
    /// 0 until the company answers.
    pub answered_at: u64,
    /// When a deal, a lift or a withdrawal ended the wait. 0 until then.
    pub settled_at: u64,
    /// 0 until the case is closed.
    pub closed_at: u64,
}

/// What both sides signed, and where the money is.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deal {
    pub terms: Terms,
    pub vault: Address,
    /// What the vault still owes.
    pub held: i128,
    /// 0 unless an appeal is waiting for the decider.
    pub appealed_at: u64,
    /// One appeal per hold period. An extension starts a new period.
    pub appeal_used: bool,
    /// 0 unless the holder was frozen again after the deal.
    pub refrozen_at: u64,
    /// What a ruling gave the claimant. The rest went back to the holder.
    pub awarded: i128,
}

#[contracttype]
pub enum Key {
    VaultWasm,
    Case(BytesN<32>),
    Deal(BytesN<32>),
    /// The case a holder currently has open for a token.
    Active(Address, Address),
    /// How many cases name this address.
    Count(Address),
    /// One of them, by its place in the list.
    Listed(Address, u32),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NoSuchCase = 1,
    /// Only real Stellar assets count, so a made-up token cannot fake a freeze.
    NotAStellarAsset = 2,
    NotFrozen = 3,
    NothingFrozen = 4,
    AlreadyOpen = 5,
    WrongStatus = 6,
    BadAmount = 7,
    BadDates = 8,
    DeciderNotNeutral = 9,
    TooEarly = 10,
    TooLate = 11,
    AppealUsed = 12,
    NoAppeal = 13,
    AlreadyAnswered = 14,
    StillFrozen = 15,
    NoDeal = 16,
}
