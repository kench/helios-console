import type { ReactNode } from "react";
import { Link } from "react-router";

import { SignInNeeded } from "../api/client";
import { signIn, signOut, signedIn } from "../auth";

/** The console's frame: a header with sign-out, and the page. */
export function Page({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="flex items-center justify-between border-b border-gray-200 pb-4 dark:border-gray-800">
        <Link
          to="/"
          className="text-lg font-semibold text-gray-900 dark:text-gray-100"
        >
          Helios console
        </Link>
        {signedIn() && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        )}
      </header>
      <main className="pt-6">
        <h1 className="mb-4 text-2xl font-semibold text-gray-900 dark:text-gray-100">
          {title}
        </h1>
        {children}
      </main>
    </div>
  );
}

export const buttonClass =
  "rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-800 " +
  "hover:bg-gray-100 disabled:cursor-wait disabled:opacity-60 " +
  "dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800";

/** Loads the list again from the Control API. */
export function RefreshButton({
  onClick,
  busy,
}: {
  onClick: () => void;
  busy: boolean;
}) {
  return (
    <button
      type="button"
      className={buttonClass}
      disabled={busy}
      onClick={onClick}
    >
      {busy ? "Refreshing…" : "Refresh"}
    </button>
  );
}

/** The sign-in prompt. */
export function SignInPrompt() {
  return (
    <div className="space-y-4">
      <p className="text-gray-700 dark:text-gray-300">
        Sign in with Google or Twitch to see your Helios devices.
      </p>
      <button
        type="button"
        className={buttonClass}
        onClick={() => void signIn(window.location.pathname)}
      >
        Sign in
      </button>
    </div>
  );
}

/** A failed load: the sign-in prompt if that's what's missing, else the error. */
export function Failure({ error }: { error: Error }) {
  if (error instanceof SignInNeeded) {
    return <SignInPrompt />;
  }
  return (
    <p role="alert" className="text-red-700 dark:text-red-400">
      {error.message}
    </p>
  );
}

/** A table with a header row. */
export function Table({
  head,
  children,
}: {
  head: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-gray-200 text-gray-600 dark:border-gray-800 dark:text-gray-400">
          <tr>
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 text-gray-900 dark:divide-gray-900 dark:text-gray-100">
          {children}
        </tbody>
      </table>
    </div>
  );
}
