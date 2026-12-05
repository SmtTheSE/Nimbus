import { RemoteConfigFile } from './config.ts';
import { RemoteCore, type RemoteDeps } from './core.ts';
import { TelegramRemote, type TelegramStatus } from './telegram.ts';
import { WifiRemote, type WifiStatus } from './wifi.ts';
import { VoiceRemote, type VoiceStatus } from './voice.ts';

export interface PhoneRemoteStatus {
  telegram: TelegramStatus;
  wifi: WifiStatus;
  voice: VoiceStatus;
}

/** Control Nimbus from your phone: Telegram (anywhere), a page on your Wi-Fi, and Voice. All off until turned on. */
export class PhoneRemote {
  readonly core: RemoteCore;
  readonly telegram: TelegramRemote;
  readonly wifi: WifiRemote;
  readonly voice: VoiceRemote;
  constructor(deps: RemoteDeps) {
    const config = new RemoteConfigFile(deps.store.dataDir);
    const httpFetch = deps.fetchImpl || fetch;
    this.core = new RemoteCore(deps);
    this.voice = new VoiceRemote(config, this.core, { fetchImpl: httpFetch });
    this.telegram = new TelegramRemote(this.core, config, httpFetch, undefined, this.voice);
    this.wifi = new WifiRemote(this.core, config);
  }

  status(): PhoneRemoteStatus {
    return { telegram: this.telegram.status(), wifi: this.wifi.status(), voice: this.voice.status() };
  }

  /** Picks up where the last launch left off. */
  async start() {
    this.telegram.start();
    await this.wifi.start();
    this.voice.start();
  }

  async stop() {
    this.voice.stop();
    this.telegram.stop();
    await this.wifi.stop();
  }
}
