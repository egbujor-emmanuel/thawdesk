import type { Signer } from '@thawdesk/client';
import type { PracticePerson } from './practice.ts';
import { connectWallet } from './wallet.ts';

interface Props {
  people: readonly PracticePerson[];
  busy: boolean;
  /** What pressing the button does, such as "Accept as your". */
  verb: string;
  walletLabel: string;
  onSign: (signer: () => Promise<Signer>) => void;
}

/** Act with a wallet, or as one of the test people made in this browser. */
export function SignIn({ people, busy, verb, walletLabel, onSign }: Props) {
  return (
    <>
      {people.length > 0 && (
        <>
          <p className="note">You made {people.length === 1 ? 'this test account' : 'these test accounts'} in this browser when you tried Thawdesk, so you can act without a wallet.</p>
          <div className="step">
            {people.map(({ name, signer }) => <button key={signer.address} disabled={busy} onClick={() => onSign(async () => signer)}>{verb} {name}</button>)}
          </div>
        </>
      )}
      <button className={people.length > 0 ? 'plain' : undefined} disabled={busy} onClick={() => onSign(connectWallet)}>{walletLabel}</button>
    </>
  );
}
