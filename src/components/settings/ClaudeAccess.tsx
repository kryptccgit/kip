import { useEffect, useRef } from 'react';
import { useApp } from '../../state/store';
import { ClaudeSignInButton } from '../ClaudeSignIn';
import { useClaudeAccount } from '../SimpleStart';
import { BTN, BTN_PRIMARY, KeyField, Row } from './parts';

/** How Claude threads get in: Claude Code's sign-in, started from here, or an Anthropic key kept encrypted in main. */
export function ClaudeAccess() {
  const [acct, recheck] = useClaudeAccount();
  const claude = useApp((s) => s.providers.find((p) => p.id === 'claude'));
  // A key saved or removed changes what Claude Code signs in with: read it again.
  const had = useRef(claude?.hasKey);
  useEffect(() => {
    if (had.current !== claude?.hasKey) recheck();
    had.current = claude?.hasKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claude?.hasKey]);
  const state =
    acct === null
      ? 'Checking the sign-in…'
      : !acct.found
        ? 'The built-in engine was not found.'
        : acct.signedIn
          ? acct.via === 'key'
            ? 'Using an API key: you pay per token.'
            : `Signed in${acct.plan ? ` on the ${acct.plan} plan` : ''}.`
          : `Not signed in. Only Claude's own models need it.${acct.error ? ` (${acct.error})` : ''}`;
  return (
    <>
      <Row label="Claude sign-in" hint={state}>
        <div className="flex gap-2">
          <button onClick={recheck} className={BTN}>
            Check again
          </button>
          {acct?.found !== false && <ClaudeSignInButton onDone={recheck} label={acct?.signedIn ? 'Sign in again' : 'Sign in'} className={`${acct?.signedIn ? BTN : BTN_PRIMARY} flex items-center gap-1.5`} />}
        </div>
      </Row>
      {claude && (
        <div className="mt-3">
          <KeyField p={claude} label="Anthropic API key (optional)" />
          <div className="mt-1 text-[11px] leading-relaxed text-white/45">
            {claude.hasKey
              ? 'A key is saved: Claude threads are billed to it at API prices, ahead of a plan sign-in. Remove it to go back to your plan.'
              : 'Only if you pay per token. With a key saved, Claude threads are billed to it at API prices, ahead of a plan sign-in.'}
          </div>
        </div>
      )}
    </>
  );
}
