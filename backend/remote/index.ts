import { RemoteConfigFile } from './config.ts';
import { RemoteCore, type RemoteDeps } from './core.ts';
import { TelegramRemote, type TelegramStatus } from './telegram.ts';
import { WifiRemote, type WifiStatus } from './wifi.ts';

export interface PhoneRemoteStatus {
  telegram: TelegramStatus;
  wifi: WifiStatus;
}

/** Control Nimbus from your phone: Telegram (anywhere) and a page on your Wi-Fi. Both off until turned on. */
export class PhoneRemote {
  readonly core: RemoteCore;
  readonly telegram: TelegramRemote;
  readonly wifi: WifiRemote;
  constructor(deps: RemoteDeps) {
    const config = new RemoteConfigFile(deps.store.dataDir);
    this.core = new RemoteCore(deps);
    this.telegram = new TelegramRemote(this.core, config);
    this.wifi = new WifiRemote(this.core, config);
  }

  status(): PhoneRemoteStatus {
    return { telegram: this.telegram.status(), wifi: this.wifi.status() };
  }

  /** Picks up where the last launch left off. */
  async start() {
    this.telegram.start();
    await this.wifi.start();
  }

  async stop() {
    this.telegram.stop();
    await this.wifi.stop();
  }
}
