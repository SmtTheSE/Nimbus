import React, { useEffect, useRef, useState } from 'react';
import { X, Check, Plug } from 'lucide-react';
import type { AntigravityStatus, ModelOption, NimbusSettings, ProviderId, SafetyMode } from '../types';

export function useModalRef(open: boolean, onClose: () => void) {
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
        <div className="flex items-center justify-between border-b border-hairline pb-3.5">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">Settings</h2>
            <p className="text-xs text-fg-muted">Antigravity Pro connection, optional providers, and OS Guard.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-hover text-fg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Antigravity Pro */}
        <div className="rounded-2xl border border-hairline bg-raised p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-fg">Antigravity Pro Account</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success-text">
              <Check className="w-3 h-3" />
              {antigravity?.ready ? 'Session Active' : antigravity?.mcpRegistered ? 'MCP Registered' : 'Ready'}
            </span>
          </div>
          <p className="text-[11.5px] text-fg-muted">
            Routes directly through your Antigravity Pro account with zero Gemini API key required.
          </p>
          <button
            type="button"
            onClick={onRegisterAntigravity}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold text-on-accent transition"
          >
            <Plug className="w-3.5 h-3.5" />
            {antigravity?.mcpRegistered ? 'Re-sync OS MCP to Antigravity Pro' : 'Connect OS MCP to Antigravity Pro'}
          </button>
        </div>

        {/* Provider & Model */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1.5">Provider</label>
            <select
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            >
              <option value="cli-agy">Antigravity Bot (agy CLI · Streaming)</option>
              <option value="cli-gemini">Gemini Bot (Signed-in CLI · Streaming)</option>
              <option value="cli-grok">Grok (Signed-in grok CLI · Streaming)</option>
              <option value="cli-claude">Claude Bot (Signed-in claude CLI · Streaming)</option>
              <option value="antigravity-pro">Antigravity App Bridge</option>
              <option value="local">Nimbus Instant OS Router</option>
              <option value="xai">Grok API (xAI)</option>
              <option value="anthropic">Anthropic API</option>
              <option value="openai">OpenAI API</option>
              <option value="ollama">Local Ollama</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1.5">Model</label>
            {models.length > 0 ? (
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Enter installed model name…"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
            )}
          </div>
        </div>

        {provider === 'antigravity-pro' && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-fg-muted mb-1">LS Address (auto-detected)</label>
              <input
                value={lsAddress}
                onChange={(e) => setLsAddress(e.target.value)}
                placeholder="host:port (optional)"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-1.5 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
            </div>
            <div>
              <label className="block text-[11px] text-fg-muted mb-1">CSRF Token (auto-detected)</label>
              <input
                type="password"
                value={csrfToken}
                onChange={(e) => setCsrfToken(e.target.value)}
                placeholder="From session env"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-1.5 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
            </div>
          </div>
        )}

        {['xai', 'anthropic', 'openai'].includes(provider) && (
          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1 uppercase">{provider} API Key</label>
            <input
              type="password"
              value={apiKeys[provider] || ''}
              onChange={(e) => setApiKeys({ ...apiKeys, [provider]: e.target.value })}
              placeholder={`Paste your ${provider} key…`}
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
        )}

        {provider === 'ollama' && (
          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1">Ollama Base URL</label>
            <input
              value={ollamaBaseUrl}
              onChange={(e) => setOllamaBaseUrl(e.target.value)}
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
        )}

        {/* Safety Mode */}
        <div>
          <label className="block text-[11px] font-medium text-fg-muted mb-1.5">OS Control Guard</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'smart', title: 'Smart Guard', sub: 'Confirm writes & shell' },
              { id: 'auto', title: 'Full Auto', sub: 'No prompts' },
              { id: 'strict', title: 'Strict', sub: 'Confirm every tool' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSafetyMode(opt.id as SafetyMode)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  safetyMode === opt.id
                    ? 'border-accent bg-accent text-on-accent'
                    : 'border-hairline bg-surface text-fg-muted hover:border-fg-faint'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className={`text-[10px] ${safetyMode === opt.id ? 'text-on-accent/75' : 'text-fg-muted'}`}>
                  {opt.sub}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs text-fg-muted">Cloud Mascot Voice Readout</label>
            <input
              type="checkbox"
              checked={mascotVoice}
              onChange={(e) => setMascotVoice(e.target.checked)}
              className="accent-[#3186ff] w-4 h-4 cursor-pointer"
            />
          </div>
          <input
            value={mascotPersona}
            onChange={(e) => setMascotPersona(e.target.value)}
            placeholder="System persona…"
            className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-hairline pt-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-1.5 text-xs text-fg-muted hover:text-fg transition"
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
            className="rounded-full bg-accent hover:opacity-90 px-5 py-1.5 text-xs font-semibold text-on-accent transition"
          >
            Save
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
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-hairline pb-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">New bot from scratch</h2>
            <p className="text-xs text-fg-muted">Give it a name and a job. It gets its own threads and memory.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-hover text-fg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] text-fg-muted mb-1">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Daily Mac Control, Full-Stack Coding, Research"
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
          <div>
            <label className="block text-[11px] text-fg-muted mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional summary"
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
          <div>
            <label className="block text-[11px] text-fg-muted mb-1">System Instructions</label>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={3}
              placeholder="Instructions shared across every thread in this project…"
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input p-3 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-hairline pt-3.5">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-1.5 text-xs text-fg-muted hover:text-fg">
            Cancel
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!name.trim()) return;
              await onCreate({ name: name.trim(), emoji: '', accent: '#09090b', description, instructions });
              setName('');
              setDescription('');
              setInstructions('');
              onClose();
            }}
            className="rounded-full bg-accent hover:opacity-90 px-5 py-1.5 text-xs font-semibold text-on-accent"
          >
            Create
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
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [url, setUrl] = useState('');

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-hairline pb-3.5">
          <h2 className="text-[15px] font-semibold text-fg">Connect MCP Server</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-hover text-fg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-[11px] text-fg-muted mb-1">Server Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GitHub, Supabase, Linear"
            className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['stdio', 'http'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTransport(t)}
              className={`rounded-xl border py-2 text-xs font-semibold ${
                transport === t ? 'border-accent bg-accent text-on-accent' : 'border-hairline bg-surface text-fg-muted'
              }`}
            >
              {t === 'stdio' ? 'Stdio Process' : 'Streamable HTTP'}
            </button>
          ))}
        </div>

        {transport === 'stdio' ? (
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] text-fg-muted mb-1">Command</label>
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="node or npx"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
            </div>
            <div>
              <label className="block text-[11px] text-fg-muted mb-1">Arguments</label>
              <input
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Space-separated CLI args"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-[11px] text-fg-muted mb-1">HTTP Endpoint URL</label>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/mcp"
              className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 font-mono text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-hairline pt-3.5">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-1.5 text-xs text-fg-muted hover:text-fg">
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
            className="rounded-full bg-accent hover:opacity-90 px-5 py-1.5 text-xs font-semibold text-on-accent"
          >
            Connect
          </button>
        </div>
      </div>
    </dialog>
  );
};
