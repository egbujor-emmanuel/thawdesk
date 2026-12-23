# Threat model

Who might cheat, what stops them, and the test that shows it. Desk tests are in `contracts/desk/src/test.rs`, switch tests in `contracts/switch/src/test.rs`, client tests in `packages/client/test/client.test.ts`.

## The company

| Attack | What stops it | Test |
|---|---|---|
| Change 50 to 5,000 in the holder's offer, then sign | The holder's signature covers the exact terms | `neither_side_can_settle_alone`, and on testnet in `npm run prove` |
| Settle without the holder | Both signatures are required | `neither_side_can_settle_alone` |
| Name itself as decider | Refused by the desk, and by the switch | `bad_terms_are_refused`, `the_company_cannot_be_the_decider_even_behind_the_switch` |
| Freeze one vault to lock everyone's money | Each case has its own vault | `freezing_one_vault_does_not_touch_another_case` |
| Freeze the holder again after the deal | Cannot be prevented. Anyone can put it on record | `freezing_again_after_a_deal_goes_on_the_record` |
| Ignore a case, then claim it answered | The late answer stays marked late | `silence_shows_after_seven_days_and_a_late_answer_stays_late` |
| Freeze with no end, after adopting the switch | An end date within its own limit is required | `a_freeze_needs_an_end_date_within_the_companys_limit` |
| Keep renewing a freeze quietly | Each one needs a new transaction and is counted | `renewing_a_freeze_is_counted` |

## The holder

| Attack | What stops it | Test |
|---|---|---|
| Open a case about a freeze that never happened | The desk reads the token itself | `a_case_needs_a_real_freeze` |
| Use a fake token that claims to be frozen | Only Stellar's built-in asset contract is accepted | `a_case_needs_a_real_freeze` |
| Move the money before the company signs | The deal fails if the amount is no longer there | `a_holder_who_moved_the_money_cannot_settle` |
| Appeal again and again to block a ruling | One appeal per hold period | `an_answered_appeal_keeps_the_hold_and_cannot_be_repeated_until_extended` |

## The decider

| Attack | What stops it | Test |
|---|---|---|
| Award more than was held | Capped at the held amount | `the_decider_can_split_but_never_award_more_than_was_held` |
| Pay a friend | The only possible payees are the claimant and the holder, both named in the signed terms | Same test |
| Stretch the hold forever | Stops at the maximum both sides signed, and at 180 days | `an_extension_stops_at_the_agreed_maximum`, `bad_terms_are_refused` |
| Rule after the time limit | Refused | `the_decider_cannot_rule_or_extend_after_the_limit` |
| Ignore an appeal | After 7 days anyone can return the money, and a late reply changes nothing | `an_ignored_appeal_frees_the_money`, `a_late_answer_cannot_undo_an_ignored_appeal` |

## Everyone else

| Attack | What stops it | Test |
|---|---|---|
| Take money straight from a vault | A vault obeys only the desk that made it | `nobody_can_empty_a_vault_directly` |
| Accept someone else's offer | Only the token's controller can sign | `neither_side_can_settle_alone` |
| Send the held money back twice | The case closes on the first | `after_the_limit_anyone_can_send_the_money_back_once` |
| Swap the statement inside an offer link | Its fingerprint must match the one on record | `a swapped statement is noticed` |
| End a timed freeze early | Refused until its date | `a_forgotten_freeze_can_be_ended_by_anyone_but_not_early` |

## What is trusted

- Stellar's own token contract, to report freezes truthfully.
- The decider, to be fair within the held amount. Both sides choose this person.
- The company's issuing account. It keeps Stellar's built-in freeze power even after adopting the switch, unless the company locks the account.

The desk has no owner, no upgrade path and no fee. Nobody, including its authors, can change it or move money held through it.
