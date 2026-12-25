import { useState } from 'react';
import { createPortal } from 'react-dom';
import { LogIn } from 'lucide-react';
import { later } from '../lib/later';
import { useApp } from '../state/store';

// What opens the sign-in (SignIn.tsx). Its terminal is only loaded then: the button is on many pages.
const SignIn = later(() => import('./SignIn').then((m) => m.SignIn));

/** The sign-in with no button of its own: /login in a message box opens it. */
export function ClaudeSignInDialog() {
  const show = useApp((s) => s.showClaudeSignIn);
  return show ? createPortal(<SignIn close={() => useApp.setState({ showClaudeSignIn: false })} />, document.body) : null;
}

/** A button that opens the sign-in. `onDone` runs when the window closes, whatever happened: check the account again there. */
export function ClaudeSignInButton({ onDone, className, label = 'Sign in to Claude' }: { onDone?: () => void; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={className ?? 'krypt-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white'}>
        <LogIn className="h-3.5 w-3.5" /> {label}
      </button>
      {open &&
        createPortal(
          <SignIn
            close={() => {
              setOpen(false);
              onDone?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}
