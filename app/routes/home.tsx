import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Helios console" },
    { name: "description", content: "Operate Helios devices and their streams." },
  ];
}

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl p-6 pt-16">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
        Helios console
      </h1>
      <p className="mt-4 text-gray-700 dark:text-gray-300">
        Sign-in and the device pages are on their way.
      </p>
    </main>
  );
}
