import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { completeSignIn } from "../auth";
import { Page, SignInPrompt } from "../components/page";

export function meta() {
  return [{ title: "Signing in · Helios console" }];
}

/** Where the managed login sends the browser back with the code. */
export default function Callback() {
  const navigate = useNavigate();
  const [error, setError] = useState<string>();
  useEffect(() => {
    completeSignIn(new URL(window.location.href)).then(
      (returnTo) => navigate(returnTo, { replace: true }),
      (failure: unknown) =>
        setError(failure instanceof Error ? failure.message : String(failure)),
    );
  }, [navigate]);
  return (
    <Page title="Signing in">
      {error === undefined ? (
        <p className="text-gray-600 dark:text-gray-400">Finishing sign-in…</p>
      ) : (
        <div className="space-y-4">
          <p role="alert" className="text-red-700 dark:text-red-400">
            {error}
          </p>
          <SignInPrompt />
        </div>
      )}
    </Page>
  );
}
