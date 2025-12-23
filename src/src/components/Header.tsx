import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Header.css';

export function Header() {
  return (
    <header className="header">
      <div className="header-left">
        <div className="logo-mark">B</div>
        <div>
          <p className="header-eyebrow">Zama FHE</p>
          <h1 className="header-title">BlindBox</h1>
          <p className="header-tagline">Encrypted address vault with client-side message sealing.</p>
        </div>
      </div>
      <ConnectButton />
    </header>
  );
}
