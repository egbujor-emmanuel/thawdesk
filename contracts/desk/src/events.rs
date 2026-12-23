use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
pub struct Opened {
    #[topic]
    pub token: Address,
    #[topic]
    pub holder: Address,
    pub id: BytesN<32>,
    pub statement: BytesN<32>,
    pub frozen_balance: i128,
}

#[contractevent]
pub struct Answered {
    #[topic]
    pub id: BytesN<32>,
    pub reason: BytesN<32>,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub id: BytesN<32>,
    pub vault: Address,
    pub held: i128,
    pub freed: i128,
    pub until: u64,
}

#[contractevent]
pub struct Extended {
    #[topic]
    pub id: BytesN<32>,
    pub until: u64,
    pub reason: BytesN<32>,
}

#[contractevent]
pub struct Appealed {
    #[topic]
    pub id: BytesN<32>,
    pub grounds: BytesN<32>,
}

#[contractevent]
pub struct AppealRejected {
    #[topic]
    pub id: BytesN<32>,
    pub reason: BytesN<32>,
}

#[contractevent]
pub struct RuledOn {
    #[topic]
    pub id: BytesN<32>,
    pub to_claimant: i128,
    pub reason: BytesN<32>,
}

#[contractevent]
pub struct ClosedCase {
    #[topic]
    pub id: BytesN<32>,
    pub outcome: crate::Outcome,
}

#[contractevent]
pub struct FrozenAgain {
    #[topic]
    pub id: BytesN<32>,
    pub at: u64,
}
