import { useState } from 'react';
import { getGatewayConfig, saveGatewayConfig } from '../api/client';
import { CheckIcon, CodeIcon, CopyIcon } from './Icons';

interface SdkConfigViewProps {
  onConfigSaved: () => void;
}

type LangTab = 'ts' | 'python' | 'curl';

export function SdkConfigView({ onConfigSaved }: SdkConfigViewProps) {
  const initial = getGatewayConfig();
  const [url, setUrl] = useState(initial.url);
  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [saved, setSaved] = useState(false);
  const [lang, setLang] = useState<LangTab>('ts');
  const [copied, setCopied] = useState(false);

  const snippets: Record<LangTab, string> = {
    ts: `import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: '${url.replace(/\/+$/, '')}/v1',
  apiKey: '${apiKey}',
  defaultHeaders: {
    'X-Aegis-Rehydrate': 'true',
  },
});

const res = await client.chat.completions.create({
  model: 'aegis/balanced',
  temperature: 0.1,
  messages: [
    { role: 'user', content: 'Email john@clinic.org to confirm their visit.' },
  ],
});

console.log(res.choices[0].message.content);`,
    python: `from openai import OpenAI

client = OpenAI(
    base_url="${url.replace(/\/+$/, '')}/v1",
    api_key="${apiKey}",
    default_headers={"X-Aegis-Rehydrate": "true"},
)

res = client.chat.completions.create(
    model="aegis/balanced",
    temperature=0.1,
    messages=[
        {"role": "user", "content": "Email john@clinic.org to confirm their visit."}
    ],
)

print(res.choices[0].message.content)`,
    curl: `curl -X POST "${url.replace(/\/+$/, '')}/v1/chat/completions" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -H "X-Aegis-Rehydrate: true" \\
  -d '{
    "model": "aegis/fast",
    "temperature": 0.1,
    "messages": [
      {"role": "user", "content": "Call +2348012345678 regarding john@clinic.org"}
    ]
  }'`,
  };

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    saveGatewayConfig({ url, apiKey });
    setSaved(true);
    onConfigSaved();
    setTimeout(() => setSaved(false), 2000);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(snippets[lang]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Gateway Endpoint Connection Settings */}
      <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-5">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
          Gateway Target Configuration
        </h2>
        <p className="mt-1 text-[11px] text-slate-500">
          Point this console at a local <code className="text-slate-300">wrangler dev</code> worker or your deployed Cloudflare Worker URL.
        </p>

        <form onSubmit={handleSave} className="mt-4 space-y-3">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
              Gateway Base URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#1E2736] bg-[#090C12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500/60 focus:outline-none"
              placeholder="http://localhost:8787"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
              Bearer API Key
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#1E2736] bg-[#090C12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500/60 focus:outline-none"
              placeholder="ag_dev_local_key"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 font-mono text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            {saved ? (
              <>
                <CheckIcon className="h-3.5 w-3.5" /> Saved &amp; Reconnected
              </>
            ) : (
              'Save & Reconnect'
            )}
          </button>
        </form>
      </section>

      {/* Drop-In OpenAI SDK Snippets */}
      <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CodeIcon className="h-4 w-4 text-sky-400" />
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Drop-In OpenAI SDK Quickstart
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded border border-[#1E2736] bg-[#090C12] p-0.5 font-mono text-[11px]">
              {(
                [
                  { id: 'ts', label: 'TypeScript' },
                  { id: 'python', label: 'Python' },
                  { id: 'curl', label: 'cURL' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLang(t.id)}
                  className={`rounded px-2 py-0.5 transition ${
                    lang === t.id
                      ? 'bg-[#172234] text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded border border-[#1E2736] bg-[#090C12] px-2 py-1 font-mono text-[10px] text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              {copied ? (
                <>
                  <CheckIcon className="h-3 w-3 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <CopyIcon className="h-3 w-3" /> Copy
                </>
              )}
            </button>
          </div>
        </div>

        <pre className="overflow-x-auto rounded-md border border-[#1E2736] bg-[#090C12] p-4 font-mono text-xs leading-relaxed text-slate-200">
          {snippets[lang]}
        </pre>
      </section>
    </div>
  );
}
