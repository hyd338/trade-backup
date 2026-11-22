import { Contract, JsonRpcProvider, Wallet, formatEther, formatUnits, getAddress, isAddress, parseUnits } from 'ethers';
import type {
  BscNetworkMode,
  BscPublicDepositConfig,
  BscTreasuryConfig,
  BscTreasuryLiveBalances,
} from '../src/types/trading.ts';

export const BSC_MAINNET_CHAIN_ID = 56;
export const BSC_TESTNET_CHAIN_ID = 97;

export const BSC_MAINNET_USDT_CONTRACT = '0x55d398326f99059fF775485246999027B3197955';
export const BSC_TESTNET_USDT_CONTRACT = '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd';

const BSC_MAINNET_FALLBACK_RPCS = [
  'https://bsc-dataseed1.binance.org',
  'https://bsc-dataseed2.binance.org',
  'https://bsc-dataseed3.binance.org',
  'https://bsc-rpc.publicnode.com',
];

const BSC_TESTNET_FALLBACK_RPCS = [
  'https://data-seed-prebsc-1-s1.binance.org:8545',
  'https://data-seed-prebsc-2-s1.binance.org:8545',
  'https://bsc-testnet-rpc.publicnode.com',
];

const ERC20_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function transfer(address to, uint256 value) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
];

// keccak256("Transfer(address,address,uint256)")
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export function isValidEvmAddress(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return isAddress(raw.trim());
}

export function normalizeEvmAddress(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!isAddress(trimmed)) return '';
  return getAddress(trimmed);
}

export function isValidTxHash(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return /^0x[0-9a-fA-F]{64}$/.test(raw.trim());
}

export function getBscExplorerBaseUrl(network: BscNetworkMode): string {
  return network === 'BSC_TESTNET' ? 'https://testnet.bscscan.com' : 'https://bscscan.com';
}

export function getBscChainId(network: BscNetworkMode): number {
  return network === 'BSC_TESTNET' ? BSC_TESTNET_CHAIN_ID : BSC_MAINNET_CHAIN_ID;
}

export const DEFAULT_COMPANY_BEP20_TREASURY_ADDRESS =
  '0x88A4E1E13545e30B0b388B6a6bdf2A1b90Cff289';

export function getDefaultBscTreasuryConfig(): BscTreasuryConfig {
  const signer = getHotWalletSignerInfo();
  const envRpc = (process.env.BSC_RPC_URL || '').trim();
  const defaultCompanyAddress =
    normalizeEvmAddress(process.env.BSC_COMPANY_DEPOSIT_ADDRESS) ||
    signer.signerAddress ||
    DEFAULT_COMPANY_BEP20_TREASURY_ADDRESS;
  return {
    enabled: Boolean(defaultCompanyAddress),
    network: 'BSC_MAINNET',
    rpcUrl: envRpc || BSC_MAINNET_FALLBACK_RPCS[0],
    usdtContractAddress: BSC_MAINNET_USDT_CONTRACT,
    usdtDecimals: 18,
    companyDepositAddress: defaultCompanyAddress,
    hotWalletAddress: signer.signerAddress || defaultCompanyAddress,
    minConfirmations: 3,
    autoPayoutOnMaturity: true,
    updatedAt: new Date().toISOString(),
  };
}

export function toPublicBscDepositConfig(config: BscTreasuryConfig): BscPublicDepositConfig {
  const cleanCompanyAddr = normalizeEvmAddress(config.companyDepositAddress);
  return {
    enabled: Boolean(config.enabled && cleanCompanyAddr),
    network: config.network,
    chainId: getBscChainId(config.network),
    usdtContractAddress: normalizeEvmAddress(config.usdtContractAddress) || BSC_MAINNET_USDT_CONTRACT,
    usdtDecimals: Number(config.usdtDecimals) || 18,
    companyDepositAddress: cleanCompanyAddr,
    minConfirmations: Math.max(1, Number(config.minConfirmations) || 3),
    explorerBaseUrl: getBscExplorerBaseUrl(config.network),
  };
}

export function getHotWalletSignerInfo(): {
  configured: boolean;
  signerAddress: string | null;
} {
  const rawKey = (process.env.BSC_HOT_WALLET_PRIVATE_KEY || '').trim();
  if (!rawKey) {
    return { configured: false, signerAddress: null };
  }
  try {
    const formattedKey = rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`;
    const wallet = new Wallet(formattedKey);
    return { configured: true, signerAddress: wallet.address };
  } catch {
    return { configured: false, signerAddress: null };
  }
}

function getRpcCandidates(config: BscTreasuryConfig): string[] {
  const candidates: string[] = [];
  const custom = (config.rpcUrl || '').trim();
  const envRpc = (process.env.BSC_RPC_URL || '').trim();
  if (custom && /^https?:\/\//i.test(custom)) candidates.push(custom);
  if (envRpc && /^https?:\/\//i.test(envRpc) && !candidates.includes(envRpc)) candidates.push(envRpc);
  const defaults =
    config.network === 'BSC_TESTNET' ? BSC_TESTNET_FALLBACK_RPCS : BSC_MAINNET_FALLBACK_RPCS;
  for (const url of defaults) {
    if (!candidates.includes(url)) candidates.push(url);
  }
  return candidates;
}

async function withBscProvider<T>(
  config: BscTreasuryConfig,
  fn: (provider: JsonRpcProvider, rpcUrl: string) => Promise<T>
): Promise<T> {
  const urls = getRpcCandidates(config);
  const chainId = getBscChainId(config.network);
  let lastError: unknown = null;

  for (const url of urls) {
    try {
      const provider = new JsonRpcProvider(url, chainId, { staticNetwork: true });
      const result = await Promise.race([
        fn(provider, url),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`BSC RPC timeout (${url})`)), 9000)
        ),
      ]);
      return result;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to connect to BNB Smart Chain RPC endpoints.');
}

function decodeTopicAddress(topic: string | undefined): string {
  if (!topic || topic.length < 42) return '';
  const hex40 = `0x${topic.slice(-40)}`;
  return isAddress(hex40) ? getAddress(hex40) : '';
}

export async function fetchBscTreasuryLiveBalances(
  config: BscTreasuryConfig
): Promise<BscTreasuryLiveBalances> {
  const signer = getHotWalletSignerInfo();
  const companyAddr = normalizeEvmAddress(config.companyDepositAddress);
  const hotAddr = normalizeEvmAddress(config.hotWalletAddress) || signer.signerAddress || '';
  const usdtAddr =
    normalizeEvmAddress(config.usdtContractAddress) ||
    (config.network === 'BSC_TESTNET' ? BSC_TESTNET_USDT_CONTRACT : BSC_MAINNET_USDT_CONTRACT);
  const decimals = Number(config.usdtDecimals) || 18;

  const base: BscTreasuryLiveBalances = {
    checkedAt: new Date().toISOString(),
    network: config.network,
    rpcConnected: false,
    companyDepositAddress: companyAddr,
    companyDepositUsdtBalance: 0,
    companyDepositBnbBalance: 0,
    hotWalletAddress: hotAddr,
    hotWalletUsdtBalance: 0,
    hotWalletBnbBalance: 0,
    signerConfigured: signer.configured,
    signerAddress: signer.signerAddress,
    signerAddressMatchesHotWallet: Boolean(
      signer.signerAddress &&
        hotAddr &&
        signer.signerAddress.toLowerCase() === hotAddr.toLowerCase()
    ),
  };

  if (!companyAddr && !hotAddr) {
    return base;
  }

  try {
    return await withBscProvider(config, async (provider) => {
      const token = new Contract(usdtAddr, ERC20_ABI, provider);
      const blockNumber = await provider.getBlockNumber();

      const [companyUsdtRaw, companyBnbRaw, hotUsdtRaw, hotBnbRaw] = await Promise.all([
        companyAddr ? token.balanceOf(companyAddr) : Promise.resolve(0n),
        companyAddr ? provider.getBalance(companyAddr) : Promise.resolve(0n),
        hotAddr ? token.balanceOf(hotAddr) : Promise.resolve(0n),
        hotAddr ? provider.getBalance(hotAddr) : Promise.resolve(0n),
      ]);

      return {
        ...base,
        checkedAt: new Date().toISOString(),
        rpcConnected: true,
        blockNumber,
        companyDepositUsdtBalance: Number(Number(formatUnits(companyUsdtRaw, decimals)).toFixed(4)),
        companyDepositBnbBalance: Number(Number(formatEther(companyBnbRaw)).toFixed(6)),
        hotWalletUsdtBalance: Number(Number(formatUnits(hotUsdtRaw, decimals)).toFixed(4)),
        hotWalletBnbBalance: Number(Number(formatEther(hotBnbRaw)).toFixed(6)),
      };
    });
  } catch (err) {
    return {
      ...base,
      rpcConnected: false,
      rpcError: err instanceof Error ? err.message : 'Unable to reach BSC RPC.',
    };
  }
}

export async function fetchAddressBep20Balances(
  config: BscTreasuryConfig,
  rawAddress: string
): Promise<{
  address: string;
  network: BscNetworkMode;
  chainId: number;
  usdtContractAddress: string;
  usdtBalance: number;
  bnbBalance: number;
  blockNumber: number;
}> {
  const normalized = normalizeEvmAddress(rawAddress);
  if (!normalized) {
    throw new Error('Invalid BEP20 wallet address.');
  }
  const usdtAddr =
    normalizeEvmAddress(config.usdtContractAddress) ||
    (config.network === 'BSC_TESTNET' ? BSC_TESTNET_USDT_CONTRACT : BSC_MAINNET_USDT_CONTRACT);
  const decimals = Number(config.usdtDecimals) || 18;

  return await withBscProvider(config, async (provider) => {
    const token = new Contract(usdtAddr, ERC20_ABI, provider);
    const [usdtRaw, bnbRaw, blockNumber] = await Promise.all([
      token.balanceOf(normalized) as Promise<bigint>,
      provider.getBalance(normalized),
      provider.getBlockNumber(),
    ]);
    return {
      address: normalized,
      network: config.network,
      chainId: getBscChainId(config.network),
      usdtContractAddress: usdtAddr,
      usdtBalance: Number(Number(formatUnits(usdtRaw, decimals)).toFixed(4)),
      bnbBalance: Number(Number(formatEther(bnbRaw)).toFixed(6)),
      blockNumber,
    };
  });
}

export interface VerifiedBep20TransferResult {
  txHash: string;
  fromAddress: string;
  toAddress: string;
  amountUsdt: number;
  blockNumber: number;
  confirmations: number;
  explorerUrl: string;
}

export async function verifyBep20UsdtTransferOnChain(
  config: BscTreasuryConfig,
  rawTxHash: string,
  expectedRecipientAddress: string,
  minAmountUsdt = 0.01
): Promise<{ ok: true; data: VerifiedBep20TransferResult } | { ok: false; error: string }> {
  const txHash = (rawTxHash || '').trim();
  if (!isValidTxHash(txHash)) {
    return {
      ok: false,
      error: 'Invalid BSC Transaction Hash format. Please paste a valid 66-character 0x... TxHash.',
    };
  }

  const targetTo = normalizeEvmAddress(expectedRecipientAddress);
  if (!targetTo) {
    return {
      ok: false,
      error: 'Target BEP20 recipient address is not configured or invalid.',
    };
  }

  const usdtContract =
    normalizeEvmAddress(config.usdtContractAddress) ||
    (config.network === 'BSC_TESTNET' ? BSC_TESTNET_USDT_CONTRACT : BSC_MAINNET_USDT_CONTRACT);
  const decimals = Number(config.usdtDecimals) || 18;
  const minConfs = Math.max(1, Number(config.minConfirmations) || 3);

  try {
    return await withBscProvider(config, async (provider) => {
      const [receipt, latestBlock] = await Promise.all([
        provider.getTransactionReceipt(txHash),
        provider.getBlockNumber(),
      ]);

      if (!receipt) {
        return {
          ok: false as const,
          error:
            'Transaction not found on BNB Smart Chain yet. Wait 5–15 seconds for block inclusion and retry.',
        };
      }

      if (receipt.status !== 1) {
        return {
          ok: false as const,
          error: 'This on-chain BSC transaction reverted / failed and cannot be credited.',
        };
      }

      const confirmations = Math.max(1, latestBlock - receipt.blockNumber + 1);
      if (confirmations < minConfs) {
        return {
          ok: false as const,
          error: `Transaction has ${confirmations} confirmation(s). Waiting for at least ${minConfs} BSC block confirmations — please retry in a few seconds.`,
        };
      }

      // Inspect ERC-20 / BEP-20 Transfer logs emitted by the official USDT contract
      let matchedFrom = '';
      let totalValueRaw = 0n;

      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== usdtContract.toLowerCase()) continue;
        if (!log.topics || log.topics.length < 3) continue;
        if (log.topics[0].toLowerCase() !== TRANSFER_TOPIC) continue;

        const fromAddr = decodeTopicAddress(log.topics[1]);
        const toAddr = decodeTopicAddress(log.topics[2]);
        if (!fromAddr || !toAddr) continue;

        if (toAddr.toLowerCase() === targetTo.toLowerCase()) {
          const val = BigInt(log.data);
          totalValueRaw += val;
          if (!matchedFrom) {
            matchedFrom = fromAddr;
          }
        }
      }

      if (totalValueRaw <= 0n || !matchedFrom) {
        return {
          ok: false as const,
          error: `No USDT (BEP20) transfer to ${targetTo} was found inside transaction ${txHash.slice(0, 12)}...`,
        };
      }

      const amountUsdt = Number(Number(formatUnits(totalValueRaw, decimals)).toFixed(6));
      if (amountUsdt < minAmountUsdt) {
        return {
          ok: false as const,
          error: `Verified USDT amount (${amountUsdt.toFixed(4)} USDT) is below the minimum required (${minAmountUsdt} USDT).`,
        };
      }

      return {
        ok: true as const,
        data: {
          txHash: receipt.hash,
          fromAddress: matchedFrom,
          toAddress: targetTo,
          amountUsdt,
          blockNumber: receipt.blockNumber,
          confirmations,
          explorerUrl: `${getBscExplorerBaseUrl(config.network)}/tx/${receipt.hash}`,
        },
      };
    });
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `BSC verification failed: ${err.message}`
          : 'Unable to verify transaction on BNB Smart Chain right now.',
    };
  }
}

export async function dispatchBep20UsdtPayoutFromHotWallet(
  config: BscTreasuryConfig,
  toAddress: string,
  amountUsdt: number
): Promise<
  | {
      ok: true;
      data: {
        txHash: string;
        blockNumber: number;
        fromAddress: string;
        toAddress: string;
        amountUsdt: number;
        explorerUrl: string;
      };
    }
  | { ok: false; error: string }
> {
  const rawKey = (process.env.BSC_HOT_WALLET_PRIVATE_KEY || '').trim();
  if (!rawKey) {
    return {
      ok: false,
      error:
        'Server-side BSC_HOT_WALLET_PRIVATE_KEY secret is not configured. Configure the secret in AI Studio Secrets for automated/one-click payouts, or use "Verify Manual Payout TxHash" after sending USDT from your wallet.',
    };
  }

  const recipient = normalizeEvmAddress(toAddress);
  if (!recipient) {
    return { ok: false, error: 'Invalid BEP20 Return Destination Wallet address.' };
  }

  if (!Number.isFinite(amountUsdt) || amountUsdt <= 0) {
    return { ok: false, error: 'Payout amount must be greater than zero.' };
  }

  const usdtContract =
    normalizeEvmAddress(config.usdtContractAddress) ||
    (config.network === 'BSC_TESTNET' ? BSC_TESTNET_USDT_CONTRACT : BSC_MAINNET_USDT_CONTRACT);
  const decimals = Number(config.usdtDecimals) || 18;
  const formattedKey = rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`;

  try {
    return await withBscProvider(config, async (provider) => {
      const signer = new Wallet(formattedKey, provider);
      const token = new Contract(usdtContract, ERC20_ABI, signer);
      const amountUnits = parseUnits(amountUsdt.toFixed(6), decimals);

      const [usdtBalRaw, bnbBalRaw, feeData] = await Promise.all([
        token.balanceOf(signer.address) as Promise<bigint>,
        provider.getBalance(signer.address),
        provider.getFeeData(),
      ]);

      if (usdtBalRaw < amountUnits) {
        const haveUsdt = Number(formatUnits(usdtBalRaw, decimals));
        return {
          ok: false as const,
          error: `Insufficient USDT in Payout Hot Wallet (${signer.address}). Available: ${haveUsdt.toFixed(2)} USDT, Required: ${amountUsdt.toFixed(2)} USDT.`,
        };
      }

      // Compute exact live BSC Mainnet/Testnet gas cost instead of an oversized static floor
      let estimatedGas = 65_000n;
      try {
        estimatedGas = await token.transfer.estimateGas(recipient, amountUnits);
      } catch {
        estimatedGas = 65_000n;
      }
      const gasLimit = (estimatedGas * 125n) / 100n;
      const gasPrice =
        feeData.gasPrice && feeData.gasPrice > 0n ? feeData.gasPrice : parseUnits('1', 'gwei');
      const requiredGasWei = gasLimit * gasPrice;

      if (bnbBalRaw < requiredGasWei) {
        const bnbBal = Number(formatEther(bnbBalRaw));
        const reqBnb = Number(formatEther(requiredGasWei));
        return {
          ok: false as const,
          error: `Payout Hot Wallet (${signer.address}) has insufficient BNB for gas (${bnbBal.toFixed(6)} BNB available, ~${reqBnb.toFixed(6)} BNB required for this BEP20 transfer). Please top up BNB gas.`,
        };
      }

      const txResponse = await token.transfer(recipient, amountUnits, {
        gasLimit,
        gasPrice,
      });
      const receipt = await txResponse.wait(1);
      if (!receipt || receipt.status !== 1) {
        return {
          ok: false as const,
          error: `On-chain BEP20 transfer reverted (TxHash: ${txResponse.hash}).`,
        };
      }

      return {
        ok: true as const,
        data: {
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
          fromAddress: signer.address,
          toAddress: recipient,
          amountUsdt: Number(amountUsdt.toFixed(4)),
          explorerUrl: `${getBscExplorerBaseUrl(config.network)}/tx/${receipt.hash}`,
        },
      };
    });
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `On-chain BEP20 payout failed: ${err.message}`
          : 'Unable to broadcast BEP20 USDT payout.',
    };
  }
}
