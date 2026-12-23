#![no_std]
//! One case, one vault.
//!
//! Each settled case keeps its disputed money at its own address. A freeze on
//! one vault therefore cannot lock the money of any other case.

use soroban_sdk::{contract, contractimpl, contracttype, token::TokenClient, Address, Env};

#[contracttype]
enum Key {
    Desk,
    Token,
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    pub fn __constructor(e: Env, desk: Address, token: Address) {
        e.storage().instance().set(&Key::Desk, &desk);
        e.storage().instance().set(&Key::Token, &token);
    }

    /// Pays out of this vault. Only the desk that created it may call this.
    pub fn pay(e: Env, to: Address, amount: i128) {
        let desk: Address = e.storage().instance().get(&Key::Desk).unwrap();
        desk.require_auth();
        let token: Address = e.storage().instance().get(&Key::Token).unwrap();
        TokenClient::new(&e, &token).transfer(&e.current_contract_address(), &to, &amount);
    }
}
