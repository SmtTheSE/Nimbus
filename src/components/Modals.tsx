import React, { useEffect, useRef, useState } from 'react';
import { X, Sparkles, CheckCircle2, Shield, Plug } from 'lucide-react';
import type { AntigravityStatus, ModelOption, NimbusSettings, ProviderId, SafetyMode } from '../types';

function useModalRef(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === ref.current) onClose();
  };
  return { ref, handleBackdropClick };
}

export const SettingsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  settings: NimbusSettings;
  modelCatalog: Record<string, ModelOption[]>;
  antigravity: AntigravityStatus | null;
  onSave: (patch: Partial<NimbusSettings>) => Promise<void>;
  onRegisterAntigravity: () => Promise<void>;
}> = ({ open, onClose, settings, modelCatalog, antigravity, onSave, onRegisterAntigravity }) => {
  const { ref, handleBackdropClick } = useModalRef(open, onClose);
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [safetyMode, setSafetyMode] = useState<SafetyMode>(settings.safetyMode);
  const [mascotVoice, setMascotVoice] = useState(settings.mascotVoice);
  const [mascotPersona, setMascotPersona] = useState(settings.mascotPersona);
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(settings.ollamaBaseUrl);
  const [lsAddress, setLsAddress] = useState(settings.antigravityLsAddress || '');
  const [csrfToken, setCsrfToken] = useState(settings.antigravityCsrfToken || '');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(settings.apiKeys || {});

  useEffect(() => {
    if (open) {
      setProvider(settings.provider);
      setModel(settings.model);
      setSafetyMode(settings.safetyMode);
      setMascotVoice(settings.mascotVoice);
      setMascotPersona(settings.mascotPersona);
      setOllamaBaseUrl(settings.ollamaBaseUrl);
      setLsAddress(settings.antigravityLsAddress || '');
      setCsrfToken(settings.antigravityCsrfToken || '');
      setApiKeys(settings.apiKeys || {});
    }
  }, [open, settings]);

  const models = modelCatalog[provider] || [];

  const handleProviderChange = (next: ProviderId) => {
    setProvider(next);
    const first = modelCatalog[next]?.[0]?.id;
    if (first) setModel(first);
  };

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">Nimbus Settings &amp; Antigravity Pro</h2>
            <p className="text-xs text-slate-400">Connect your Antigravity Pro account (no Gemini API key needed) or add optional models.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Antigravity Pro Primary Panel */}
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/8 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
              <Sparkles className="w-4 h-4 text-sky-400" />
              Antigravity Pro Account Bridge
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                antigravity?.ready || antigravity?.mcpRegistered
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              {antigravity?.ready ? 'Pro Session Detected' : antigravity?.mcpRegistered ? 'OS MCP Registered' : 'Ready to Link'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
            <div>
              Antigravity CLI (`agy`):{' '}
              <strong className={antigravity?.agyInstalled ? 'text-emerald-300' : 'text-slate-400'}>
                {antigravity?.agyInstalled ? 'Installed' : 'Not on PATH'}
              </strong>
            </div>
            <div>
              OS MCP Registered:{' '}
              <strong className={antigravity?.mcpRegistered ? 'text-emerald-300' : 'text-amber-300'}>
                {antigravity?.mcpRegistered ? 'Yes' : 'Not yet'}
              </strong>
            </div>
          </div>
          <button
            type="button"
            onClick={onRegisterAntigravity}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition"
          >
            <Plug className="w-3.5 h-3.5" />
            {antigravity?.mcpRegistered
              ? 'Update Nimbus OS Control MCP in Antigravity Pro'
              : '1-Click Connect OS Control MCP to Antigravity Pro'}
          </button>
        </div>

        {/* Provider & Model */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Active Brain Provider</label>
            <select
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
            >
              <option value="antigravity-pro">Antigravity Pro Account (Primary)</option>
              <option value="local">Nimbus Instant OS Router (Offline)</option>
              <option value="xai">Grok (xAI)</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="openai">OpenAI</option>
              <option value="ollama">Local Ollama / LM Studio</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Model Tier / ID</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Provider-specific fields */}
        {provider === 'antigravity-pro' && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Optional LS Address (auto-detected if launched via AGY)</label>
              <input
                value={lsAddress}
                onChange={(e) => setLsAddress(e.target.value)}
                placeholder="localhost:52590"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Optional CSRF Token</label>
              <input
                type="password"
                value={csrfToken}
                onChange={(e) => setCsrfToken(e.target.value)}
                placeholder="Auto-read from env"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200"
              />
            </div>
          </div>
        )}

        {['xai', 'anthropic', 'openai'].includes(provider) && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1 uppercase">{provider} API Key</label>
            <input
              type="password"
              value={apiKeys[provider] || ''}
              onChange={(e) => setApiKeys({ ...apiKeys, [provider]: e.target.value })}
              placeholder={`Paste your ${provider} key…`}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        )}

        {provider === 'ollama' && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Ollama / LM Studio Base URL</label>
            <input
              value={ollamaBaseUrl}
              onChange={(e) => setOllamaBaseUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        )}

        {/* Safety Mode */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5">
            <Shield className="w-3.5 h-3.5 text-amber-400" /> OS Control Safety Mode
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'smart', title: 'Smart Guard', sub: 'Confirm writes & shell' },
              { id: 'auto', title: 'Full Auto', sub: 'Instant execution' },
              { id: 'strict', title: 'Strict', sub: 'Approve every tool' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSafetyMode(opt.id as SafetyMode)}
                className={`rounded-xl border p-2 text-left transition ${
                  safetyMode === opt.id
                    ? 'border-sky-400 bg-sky-500/15 text-white'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className="text-[10px] opacity-80">{opt.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Mascot Persona & Voice */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-300">Cloud Mascot Voice Readout (OS TTS)</label>
            <input
              type="checkbox"
              checked={mascotVoice}
              onChange={(e) => setMascotVoice(e.target.checked)}
              className="accent-sky-400 w-4 h-4 cursor-pointer"
            />
          </div>
          <input
            value={mascotPersona}
            onChange={(e) => setMascotPersona(e.target.value)}
            placeholder="Mascot persona…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={async () => {
              await onSave({
                provider,
                model,
                safetyMode,
                mascotVoice,
                mascotPersona,
                ollamaBaseUrl,
                antigravityLsAddress: lsAddress.trim(),
                antigravityCsrfToken: csrfToken.trim(),
                apiKeys,
              });
              onClose();
            }}
            className="rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-1.5 text-xs font-semibold text-slate-950"
          >
            Save Settings
          </button>
        </div>
      </div>
    </dialog>
  );
};

export const NewProjectModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreate: (payload: { name: string; emoji: string; accent: string; description: string; instructions: string }) => Promise<void>;
}> = ({ open, onClose, onCreate }) => {
  const { ref, handleBackdropClick } = useModalRef(open, onClose);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('☁️');
  const [accent, setAccent] = useState('#38bdf8');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">New Workspace-Free Project</h2>
            <p className="text-xs text-slate-400">Organize threads, instructions &amp; MCPs without locking a folder path.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-[72px_1fr] gap-2.5">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Emoji</label>
            <input
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-center text-base"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Project Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Daily Mac Automation, SaaS Coding, Research"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">Accent:</span>
          {['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#fb7185'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setAccent(c)}
              className={`w-6 h-6 rounded-full border-2 ${accent === c ? 'border-white scale-110' : 'border-transparent'}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Short Description</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What does this project focus on?"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Custom System Instructions</label>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={3}
            placeholder="How should Nimbus orchestrate coding & everyday tasks in this project?"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            Cancel
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!name.trim()) return;
              await onCreate({ name: name.trim(), emoji, accent, description, instructions });
              setName('');
              setDescription('');
              setInstructions('');
              onClose();
            }}
            className="rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-1.5 text-xs font-semibold text-slate-950"
          >
            Create Project
          </button>
        </div>
      </div>
    </dialog>
  );
};

export const AddMcpModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onAdd: (cfg: Record<string, unknown>) => Promise<void>;
}> = ({ open, onClose, onAdd }) => {
  const { ref, handleBackdropClick } = useModalRef(open, onClose);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'http'>('stdio');
  const [command, setCommand] = useState('npx');
  const [argsText, setArgsText] = useState('-y @modelcontextprotocol/server-filesystem ~');
  const [url, setUrl] = useState('');

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-base font-semibold text-white">Connect External MCP Server</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Server Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GitHub MCP, Supabase MCP, Linear MCP"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['stdio', 'http'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTransport(t)}
              className={`rounded-lg border py-2 text-xs font-semibold uppercase ${
                transport === t
                  ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {t === 'stdio' ? 'Local Stdio Process' : 'Streamable HTTP URL'}
            </button>
          ))}
        </div>

        {transport === 'stdio' ? (
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Command</label>
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Arguments (space-separated)</label>
              <input
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-xs text-slate-400 mb-1">Streamable HTTP Endpoint URL</label>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/mcp"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            Cancel
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!name.trim()) return;
              await onAdd({
                name: name.trim(),
                transport,
                command: transport === 'stdio' ? command.trim() : '',
                args: transport === 'stdio' ? argsText.trim().split(/\s+/).filter(Boolean) : [],
                url: transport === 'http' ? url.trim() : '',
                enabled: true,
              });
              setName('');
              onClose();
            }}
            className="rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-1.5 text-xs font-semibold text-slate-950"
          >
            Connect Server
          </button>
        </div>
      </div>
    </dialog>
  );
};
