import { RemoteConfigFile } from './config.ts';
import { RemoteCore, type RemoteDeps } from './core.ts';
import { TelegramRemote, type TelegramStatus } from './telegram.ts';
import { IMessageRemote, type IMessageStatus } from './imessage.ts';
import { WifiRemote, type WifiStatus } from './wifi.ts';
import { VoiceRemote, type VoiceStatus } from './voice.ts';

export interface PhoneRemoteStatus {
  telegram: TelegramStatus;
  imessage: IMessageStatus;
  wifi: WifiStatus;
  voice: VoiceStatus;
}

/** Control Nimbus from your phone: Telegram (anywhere), iMessage (on a Mac), a page on your Wi-Fi, and Voice. All off until turned on. */
export class PhoneRemote {
  readonly core: RemoteCore;
  readonly telegram: TelegramRemote;
  readonly imessage: IMessageRemote;
  readonly wifi: WifiRemote;
  readonly voice: VoiceRemote;
  constructor(deps: RemoteDeps) {
    const config = new RemoteConfigFile(deps.store.dataDir);
    const httpFetch = deps.fetchImpl || fetch;
    this.core = new RemoteCore(deps);
    this.voice = new VoiceRemote(config, this.core, { fetchImpl: httpFetch });
    this.telegram = new TelegramRemote(this.core, config, httpFetch, undefined, this.voice);
    this.imessage = new IMessageRemote(this.core, config);
    this.wifi = new WifiRemote(this.core, config);
  }

  status(): PhoneRemoteStatus {
    return { telegram: this.telegram.status(), imessage: this.imessage.status(), wifi: this.wifi.status(), voice: this.voice.status() };
  }

  /** Picks up where the last launch left off. */
  async start() {
    this.telegram.start();
    this.imessage.start();
    await this.wifi.start();
    this.voice.start();
  }

  async stop() {
    this.voice.stop();
    this.telegram.stop();
    this.imessage.stop();
    await this.wifi.stop();
  }
}
