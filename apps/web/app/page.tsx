export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-slate-950">
      <section className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-10 shadow-sm">
        <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-teal-700">
          DoxAI
        </p>
        <h1 className="text-4xl font-semibold tracking-tight">
          Chat with your documents.
        </h1>
        <p className="mt-5 leading-7 text-slate-600">
          A private place to find answers in your PDFs, with sources you can
          check.
        </p>
        <p className="mt-8 border-t border-slate-100 pt-5 text-sm text-slate-500">
          The application foundation is ready. Document chat is coming next.
        </p>
      </section>
    </main>
  );
}
