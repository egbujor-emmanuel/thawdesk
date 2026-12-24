# Threat model

Who might cheat, what stops them, and the test that shows it. Desk tests are in `contracts/desk/src/test.rs`, switch tests in `contracts/switch/src/test.rs`, client tests in `packages/client/test`.

## The company

| Attack | What stops it | Test |
|---|---|---|
| Change 50 to 5,000 in the holder's offer, then sign | The holder's signature covers the exact terms | `neither_side_can_settle_alone`, and in a test network simulation in `npm run prove` |
| Settle without the holder | Both signatures are required | `neither_side_can_settle_alone` |
| Name itself as decider | Its own address is refused by the desk, and by the switch. A second address it controls cannot be detected, so the holder should know who the decider is before signing | `bad_terms_are_refused`, `the_company_cannot_be_the_decider_even_behind_the_switch` |
| Freeze one vault to lock everyone's money | Each case has its own vault | `freezing_one_vault_does_not_touch_another_case` |
| Freeze the holder again after the deal | Cannot be prevented. Anyone can put it on record | `freezing_again_after_a_deal_goes_on_the_record` |
| Delay a payment by freezing the vault or the holder | Cannot be prevented. A ruling refused this way can be tried again only by the decider, and only before the time limit. If the freeze lasts past the limit, the money goes back to the holder, as if the company had dropped the claim. Sending it back can be tried by anyone, and works once the freeze ends. Behind the switch, that freeze must end too | `freezing_one_vault_does_not_touch_another_case`, `a_ruling_still_pays_the_claimant_if_the_holder_is_frozen_again` |
| Take back part of a vault, on a token with clawback | Cannot be prevented. What is left still goes to the right people | `what_is_left_after_a_clawback_can_still_be_paid_out`, `an_emptied_vault_can_still_be_closed` |
| Ignore a case, then answer, accept or lift late | The silence stays on the record | `silence_shows_after_seven_days_and_a_late_answer_stays_late`, `accepting_or_lifting_late_does_not_erase_the_silence` |
| Lift the freeze, then use the old offer to hold money anyway | An offer works only while the holder is frozen | `an_old_offer_cannot_be_used_once_the_holder_is_free` |
| Freeze with no end, after adopting the switch | An end date within its own limit is required | `a_freeze_needs_an_end_date_within_the_companys_limit` |
| Turn a timed freeze into a lasting one, with a desk of its own that only pretends to settle | The switch checks that the holder really was unfrozen | `a_fake_desk_cannot_turn_a_timed_freeze_into_a_lasting_one` |
| Keep renewing a freeze quietly | Each one needs a new transaction and is counted | `renewing_a_freeze_is_counted` |

## The holder

| Attack | What stops it | Test |
|---|---|---|
| Open a case about a freeze that never happened | The desk reads the token itself | `a_case_needs_a_real_freeze` |
| Use a fake token that claims to be frozen | Only Stellar's built-in asset contract is accepted | `a_case_needs_a_real_freeze` |
| Move the money before the company signs | The deal fails if the amount is no longer there | `a_holder_who_moved_the_money_cannot_settle` |
| Fill a company's list by opening and withdrawing cases | Cannot be prevented, and each one costs a transaction. The list shows 20 at a time, newest first, with older ones a click away | None |
| Appeal again and again to block a ruling | One appeal per hold period | `an_answered_appeal_keeps_the_hold_and_cannot_be_repeated_until_extended` |

An offer the holder signed stays usable until its date, at most 7 days, even if they sign a smaller one later. The company may accept either. Withdrawing the case cancels them all, and the site says so when an offer is signed (`withdrawing_a_case_cancels_the_offers_signed_for_it`).

## The claimant

The claimant never signs, so the desk promises them little.

| Risk | What happens | Test |
|---|---|---|
| The company gives the money back early | Allowed. The hold exists only because the company stands behind the claim | `the_company_can_drop_it_early` |
| Their account cannot receive the token | The site refuses to make such an offer. If it happens later, the ruling fails and can be tried again before the time limit | `knows who can be paid` |
| Their address belongs to a shared exchange account | Refused by the site, because the payment could not be matched to them | `refuses an exchange customer address, which would lose track of the money` |

The contract does not require the claimant to be able to receive the token. If it did, a claimant could block the deal by closing that door, and keep the whole balance frozen.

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
| Send a link signed by someone else, or not at all | The whole deal is run in simulation before the company is asked to sign | `a link signed by anyone but the holder is refused before asking the network` |
| Send a link with impossible dates or amounts | Refused when the link is read | `hostile links` |
| Name a stranger as claimant or decider in a case about a worthless token called USDC | Cannot be prevented, because they never sign. Every row in the list shows which account issued the token | `a case found twice is listed once, newest first` |
| Swap the statement inside an offer link | Its fingerprint must match the one on record | `a swapped statement is noticed` |
| End a timed freeze early | Refused until its date | `a_forgotten_freeze_can_be_ended_by_anyone_but_not_early` |

## What is trusted

- Stellar's own token contract, to report freezes truthfully.
- The decider, to be fair within the held amount. Both sides choose this person.
- The company's issuing account. It keeps Stellar's built-in freeze power even after adopting the switch, unless the company locks the account.
- A company's website, as shown by the site, is what the company claims. Stellar does not check it.

The desk has no owner, no upgrade path and no fee. Nobody, including its authors, can change it. Held money moves only by the signed terms, the company giving it back, or a clawback by the token company itself.

Records of old cases can be archived by the network when nobody pays to keep them. They are not lost: the next transaction that needs one restores it, at that sender's cost.
