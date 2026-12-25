import { Database, KeyRound, Rocket, ShieldCheck } from 'lucide-react';

export function ConfigMissingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-[var(--shadow-pop)] sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <ShieldCheck className="size-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Permission Portal — setup required</h1>
            <p className="text-sm text-slate-500">The frontend is running, but it is not connected to a Supabase project yet.</p>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Missing environment variables</p>
          <p className="mt-1 leading-relaxed">
            {!import.meta.env.VITE_SUPABASE_URL ? (
              <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_URL</code>
            ) : null}{' '}
            {!import.meta.env.VITE_SUPABASE_ANON_KEY ? (
              <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_ANON_KEY</code>
            ) : null}{' '}
            {!/^https?:\/\//.test(import.meta.env.VITE_SUPABASE_URL ?? '') && import.meta.env.VITE_SUPABASE_URL
              ? 'VITE_SUPABASE_URL must start with http:// or https://.'
              : ''}
          </p>
        </div>

        <ol className="mt-6 space-y-4 text-sm text-slate-700">
          <li className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">1</span>
            <div>
              <p className="flex items-center gap-1.5 font-medium text-slate-900">
                <Database className="size-4 text-slate-400" /> Create/link a Supabase project
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Apply the migrations in <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">supabase/migrations</code>, deploy the Edge Functions
                and set the Edge Function secrets. See <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">docs/DEPLOYMENT.md</code>.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">2</span>
            <div>
              <p className="flex items-center gap-1.5 font-medium text-slate-900">
                <KeyRound className="size-4 text-slate-400" /> Configure the frontend environment
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Copy <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.env.example</code> to{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.env.local</code> and set the project URL and the{' '}
                <strong>anon</strong> key (never the service-role key).
              </p>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
{`VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<public-anon-key>`}
              </pre>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">3</span>
            <div>
              <p className="flex items-center gap-1.5 font-medium text-slate-900">
                <Rocket className="size-4 text-slate-400" /> Bootstrap the college & rebuild
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Run <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">bootstrap_college(...)</code> as the database owner (see README), restart{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">npm run dev</code> or redeploy. On Vercel, add the same variables in Project
                Settings → Environment Variables and redeploy.
              </p>
            </div>
          </li>
        </ol>
      </div>
    </div>
  );
}
