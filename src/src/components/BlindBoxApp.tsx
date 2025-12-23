import { useMemo, useState } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { Contract, Wallet, getAddress } from 'ethers';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { useEthersSigner } from '../hooks/useEthersSigner';
import { CONTRACT_ADDRESS, CONTRACT_ABI } from '../config/contracts';
import { decryptWithAddressKey, encryptWithAddressKey } from '../utils/crypto';
import '../styles/BlindBox.css';

type MessageRecord = {
  payload: string;
  createdAt: number;
};

const formatTimestamp = (value?: number) => (value ? new Date(value * 1000).toLocaleString() : '--');

const shorten = (value: string, size = 6) =>
  value ? `${value.slice(0, size)}...${value.slice(-4)}` : '';

export function BlindBoxApp() {
  const { address } = useAccount();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [activeKey, setActiveKey] = useState<string>('');
  const [generatedKey, setGeneratedKey] = useState<string>('');
  const [messageInput, setMessageInput] = useState<string>('');
  const [status, setStatus] = useState<string>('');
  const [isWritingKey, setIsWritingKey] = useState(false);
  const [isDecryptingKey, setIsDecryptingKey] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [decryptedMessages, setDecryptedMessages] = useState<Record<number, string>>({});

  const contractReady = true;

  const { data: hasBox } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'hasBox',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && contractReady) },
  });

  const {
    data: boxData,
    refetch: refetchBox,
    isFetching: fetchingBox,
  } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getBox',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && hasBox && contractReady) },
  });

  const {
    data: messageData,
    refetch: refetchMessages,
    isFetching: fetchingMessages,
  } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getMessages',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && hasBox && contractReady) },
  });

  const boxDetails = useMemo(
    () =>
      boxData
        ? {
            encryptedKey: boxData[0] as string,
            createdAt: Number(boxData[1]),
            updatedAt: Number(boxData[2]),
            messageCount: Number(boxData[3]),
          }
        : null,
    [boxData],
  );

  const messages: MessageRecord[] = useMemo(() => {
    if (!Array.isArray(messageData)) {
      return [];
    }
    return (messageData as any[]).map(entry => ({
      payload: entry.payload ?? entry[0],
      createdAt: Number(entry.createdAt ?? entry[1]),
    }));
  }, [messageData]);

  const keyReady = Boolean(activeKey);

  const handleCreateOrRotate = async (mode: 'create' | 'rotate') => {
    if (!instance) {
      setStatus('Encryption SDK is still loading.');
      return;
    }
    if (!address) {
      setStatus('Connect a wallet to continue.');
      return;
    }
    if (!contractReady) {
      setStatus('Set the deployed contract address before interacting.');
      return;
    }

    const signer = await signerPromise;
    if (!signer) {
      setStatus('Signer unavailable.');
      return;
    }

    setIsWritingKey(true);
    setStatus(mode === 'create' ? 'Encrypting a fresh address for your box...' : 'Rotating your encrypted key...');

    try {
      const freshAddress = Wallet.createRandom().address;
      const input = instance.createEncryptedInput(CONTRACT_ADDRESS, address);
      input.addAddress(freshAddress);
      const encryptedInput = await input.encrypt();

      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx =
        mode === 'create'
          ? await contract.createBox(encryptedInput.handles[0], encryptedInput.inputProof)
          : await contract.rotateBoxKey(encryptedInput.handles[0], encryptedInput.inputProof);

      await tx.wait();
      setGeneratedKey(freshAddress);
      setActiveKey(freshAddress);
      setDecryptedMessages({});
      setStatus(mode === 'create' ? 'Box created and key stored.' : 'Key rotated successfully.');
      await refetchBox();
      await refetchMessages();
    } catch (error) {
      console.error('Failed to submit encrypted key:', error);
      setStatus('Failed to submit the encrypted key.');
    } finally {
      setIsWritingKey(false);
    }
  };

  const handleDecryptKey = async () => {
    if (!instance) {
      setStatus('Encryption SDK is still loading.');
      return;
    }
    if (!address || !boxDetails?.encryptedKey) {
      setStatus('No encrypted key found to decrypt.');
      return;
    }
    if (!contractReady) {
      setStatus('Set the deployed contract address before interacting.');
      return;
    }
    const signer = await signerPromise;
    if (!signer) {
      setStatus('Signer unavailable.');
      return;
    }

    setIsDecryptingKey(true);
    setStatus('Requesting decryption through Zama relayer...');

    try {
      const keypair = instance.generateKeypair();
      const contractAddresses = [CONTRACT_ADDRESS];
      const startTime = Math.floor(Date.now() / 1000).toString();
      const durationDays = '10';

      const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTime, durationDays);
      const signature = await signer.signTypedData(
        eip712.domain,
        { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
        eip712.message,
      );

      const result = await instance.userDecrypt(
        [{ handle: boxDetails.encryptedKey, contractAddress: CONTRACT_ADDRESS }],
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractAddresses,
        address,
        startTime,
        durationDays,
      );

      const clearKey = getAddress(result[boxDetails.encryptedKey as string]);
      setActiveKey(clearKey);
      setStatus('Encrypted key decrypted and ready to use.');
    } catch (error) {
      console.error('Failed to decrypt key:', error);
      setStatus('Unable to decrypt the stored key.');
    } finally {
      setIsDecryptingKey(false);
    }
  };

  const handleStoreMessage = async () => {
    if (!activeKey) {
      setStatus('Decrypt or generate a key first.');
      return;
    }
    if (!messageInput.trim()) {
      setStatus('Type a message to seal.');
      return;
    }
    if (!contractReady) {
      setStatus('Set the deployed contract address before interacting.');
      return;
    }
    const signer = await signerPromise;
    if (!signer) {
      setStatus('Signer unavailable.');
      return;
    }

    setIsSending(true);
    setStatus('Encrypting message with your box key...');

    try {
      const payload = await encryptWithAddressKey(activeKey, messageInput.trim());
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.storeEncryptedMessage(payload);
      await tx.wait();
      setMessageInput('');
      setDecryptedMessages({});
      setStatus('Message sealed inside your box.');
      await refetchMessages();
      await refetchBox();
    } catch (error) {
      console.error('Failed to store message:', error);
      setStatus('Unable to store the encrypted message.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDecryptMessage = async (index: number, payload: string) => {
    if (!activeKey) {
      setStatus('Decrypt your box key first.');
      return;
    }
    try {
      const clear = await decryptWithAddressKey(activeKey, payload);
      setDecryptedMessages(prev => ({ ...prev, [index]: clear }));
      setStatus('Message decrypted locally.');
    } catch (error) {
      console.error('Failed to decrypt message:', error);
      setStatus('Unable to decrypt this message with the current key.');
    }
  };

  const boxStatusText = !address
    ? 'Connect a wallet to start.'
    : hasBox
      ? 'Box ready'
      : 'Create your box';

  return (
    <div className="blindbox-shell">
      <div className="eyebrow">Encrypted box</div>
      <div className="page-title">BlindBox</div>
      <p className="page-subtitle">
        Generate a secret address, encrypt it with Zama, and use it to lock away your messages. Decryption never touches
        the chain.
      </p>

      <div className="status-row">
        <div className="status-chip">{boxStatusText}</div>
        {boxDetails && (
          <div className="status-chip muted">
            {boxDetails.messageCount} message{boxDetails.messageCount === 1 ? '' : 's'}
          </div>
        )}
        {keyReady && <div className="status-chip accent">Key ready</div>}
        {(fetchingMessages || fetchingBox || zamaLoading) && <div className="status-chip muted">Syncing...</div>}
      </div>

      {zamaError ? <div className="callout error">Encryption SDK error: {zamaError}</div> : null}
      {!contractReady ? (
        <div className="callout error">
          CONTRACT_ADDRESS is still set to zero. Deploy BlindBox to Sepolia with your private key and update the address
          in src/src/config/contracts.ts to start using the dapp.
        </div>
      ) : null}
      {status ? <div className="callout info">{status}</div> : null}

      <div className="blindbox-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <p className="panel-eyebrow">Box key</p>
              <h3 className="panel-title">{hasBox ? 'Manage key' : 'Create your box'}</h3>
            </div>
            <span className="pill">{hasBox ? 'Existing' : 'New'}</span>
          </div>

          <div className="key-block">
            <div>
              <p className="label">Active key</p>
              <p className="value">{activeKey ? activeKey : 'Not loaded yet'}</p>
            </div>
            <div>
              <p className="label">Encrypted handle</p>
              <p className="value mono">
                {boxDetails?.encryptedKey ? shorten(boxDetails.encryptedKey as string, 10) : '---'}
              </p>
            </div>
          </div>

          <div className="button-row">
            <button
              className="primary"
              disabled={isWritingKey || zamaLoading || Boolean(hasBox)}
              onClick={() => handleCreateOrRotate('create')}
            >
              {isWritingKey ? 'Encrypting...' : 'Create box with new key'}
            </button>
            <button
              className="ghost"
              disabled={isWritingKey || zamaLoading || !hasBox}
              onClick={() => handleCreateOrRotate('rotate')}
            >
              {isWritingKey ? 'Submitting...' : 'Rotate key'}
            </button>
          </div>

          <div className="button-row">
            <button className="secondary" disabled={isDecryptingKey || !hasBox} onClick={handleDecryptKey}>
              {isDecryptingKey ? 'Decrypting key...' : 'Decrypt stored key'}
            </button>
            {generatedKey ? (
              <div className="helper-chip">Fresh key: {shorten(generatedKey)}</div>
            ) : (
              <div className="helper-chip muted">Keys never leave your browser.</div>
            )}
          </div>

          <div className="meta-grid">
            <div>
              <p className="label">Created</p>
              <p className="value">{formatTimestamp(boxDetails?.createdAt)}</p>
            </div>
            <div>
              <p className="label">Updated</p>
              <p className="value">{formatTimestamp(boxDetails?.updatedAt)}</p>
            </div>
            <div>
              <p className="label">Messages</p>
              <p className="value">{boxDetails?.messageCount ?? 0}</p>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <p className="panel-eyebrow">Store message</p>
              <h3 className="panel-title">Seal text with your key</h3>
            </div>
            <span className="pill">Client-side AES-GCM</span>
          </div>

          <textarea
            className="message-input"
            placeholder="Write something only your decrypted key can unlock."
            value={messageInput}
            onChange={e => setMessageInput(e.target.value)}
          />

          <div className="button-row">
            <button className="primary" disabled={isSending || !hasBox} onClick={handleStoreMessage}>
              {isSending ? 'Sending...' : 'Encrypt & store'}
            </button>
            <div className="helper-chip muted">
              Strings are encrypted with your plaintext address key before hitting the contract.
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <p className="panel-eyebrow">History</p>
            <h3 className="panel-title">Messages inside your box</h3>
          </div>
          <span className="pill">{fetchingMessages ? 'Refreshing...' : `${messages.length} stored`}</span>
        </div>

        {messages.length === 0 ? (
          <p className="empty">No messages yet. Seal one above to get started.</p>
        ) : (
          <div className="message-list">
            {messages.map((item, index) => (
              <div key={index} className="message-card">
                <div className="message-top">
                  <div>
                    <p className="label">Stored</p>
                    <p className="value">{formatTimestamp(item.createdAt)}</p>
                  </div>
                  <div className="pill mono small">{shorten(item.payload, 12)}</div>
                </div>
                <p className="cipher">{item.payload}</p>
                <div className="message-actions">
                  <button className="secondary" disabled={!keyReady} onClick={() => handleDecryptMessage(index, item.payload)}>
                    {decryptedMessages[index] ? 'Re-decrypt' : 'Decrypt with key'}
                  </button>
                  {decryptedMessages[index] ? (
                    <div className="plaintext">
                      <p className="label">Plaintext</p>
                      <p className="value">{decryptedMessages[index]}</p>
                    </div>
                  ) : (
                    <p className="helper-chip muted">Requires the plaintext key.</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
