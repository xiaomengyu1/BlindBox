import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'BlindBox',
  projectId: '3c74e0e1b3cdd4414f6a3f6ad7f67f0b', // static id to avoid env vars
  chains: [sepolia],
  ssr: false,
});
