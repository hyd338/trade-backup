import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Plus, ShieldCheck, Users } from 'lucide-react';
import type {
  AppRoute,
  P2PAd,
  P2PAsset,
  P2PFiat,
  P2POrder,
  P2PPaymentMethod,
  P2PSide,
  WalletAsset,
} from '../types/trading';
import { formatDateTime, formatQty } from '../utils/format';
import { TradingSuiteBar } from './TradingSuiteBar';

interface P2PViewProps {
  ads: P2PAd[];
  orders: P2POrder[];
  wallets: WalletAsset[];
  onCreateAd: (payload: {
    side: P2PSide;
    asset: P2PAsset;
    fiat: P2PFiat;
    pricePerUnit: number;
    availableCrypto: number;
    minFiat: number;
    maxFiat: number;
    paymentMethods: P2PPaymentMethod[];
    terms?: string;
  }) => Promise<void>;
  onCreateOrder: (payload: {
    adId: string;
    fiatAmount: number;
    paymentMethod: P2PPaymentMethod;
  }) => Promise<P2POrder>;
  onOrderAction: (orderId: string, action: 'MARK_PAID' | 'RELEASE' | 'CANCEL') => Promise<void>;
  onNavigate?: (route: AppRoute) => void;
}

const ASSETS: P2PAsset[] = ['USDT', 'USDC', 'BTC', 'ETH'];
const FIATS: P2PFiat[] = ['USD', 'EUR', 'GBP', 'INR', 'AED'];
const PAYMENT_METHODS: P2PPaymentMethod[] = [
  'Bank Wire',
  'PayPal',
  'SEPA',
  'Wise',
  'Revolut',
  'Zelle',
  'UPI',
];

export const P2PView: React.FC<P2PViewProps> = ({
  ads,
  orders,
  wallets,
  onCreateAd,
  onCreateOrder,
  onOrderAction,
  onNavigate,
}) => {
  const [userSide, setUserSide] = useState<P2PSide>('BUY');
  const [assetFilter, setAssetFilter] = useState<P2PAsset>('USDT');
  const [fiatFilter, setFiatFilter] = useState<P2PFiat | 'ALL'>('ALL');
  const [methodFilter, setMethodFilter] = useState<P2PPaymentMethod | 'ALL'>('ALL');

  const [selectedAd, setSelectedAd] = useState<P2PAd | null>(null);
  const [tradeFiatInput, setTradeFiatInput] = useState('500');
  const [tradePaymentMethod, setTradePaymentMethod] = useState<P2PPaymentMethod>('Bank Wire');
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);

  const [postModalOpen, setPostModalOpen] = useState(false);
  const [adSide, setAdSide] = useState<P2PSide>('SELL');
  const [adAsset, setAdAsset] = useState<P2PAsset>('USDT');
  const [adFiat, setAdFiat] = useState<P2PFiat>('USD');
  const [adPrice, setAdPrice] = useState('1.002');
  const [adQty, setAdQty] = useState('2500');
  const [adMinFiat, setAdMinFiat] = useState('100');
  const [adMaxFiat, setAdMaxFiat] = useState('2500');
  const [adMethods, setAdMethods] = useState<P2PPaymentMethod[]>(['Bank Wire', 'PayPal']);
  const [adTerms, setAdTerms] = useState('Instant release after payment verification.');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredAds = useMemo(() => {
    // When userSide is BUY, user wants ads where merchant side is SELL (and vice versa)
    const targetAdSide: P2PSide = userSide === 'BUY' ? 'SELL' : 'BUY';
    return ads.filter((a) => {
      if (a.side !== targetAdSide) return false;
      if (a.asset !== assetFilter) return false;
      if (fiatFilter !== 'ALL' && a.fiat !== fiatFilter) return false;
      if (methodFilter !== 'ALL' && !a.paymentMethods.includes(methodFilter)) return false;
      return a.availableCrypto > 0;
    });
  }, [ads, userSide, assetFilter, fiatFilter, methodFilter]);

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === activeOrderId) || orders[0] || null,
    [orders, activeOrderId]
  );

  const openOrderModal = (ad: P2PAd) => {
    setSelectedAd(ad);
    setTradeFiatInput(String(Math.max(ad.minFiat, Math.min(ad.maxFiat, 500))));
    setTradePaymentMethod(ad.paymentMethods[0] || 'Bank Wire');
    setFeedback(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAd) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const order = await onCreateOrder({
        adId: selectedAd.id,
        fiatAmount: Number.parseFloat(tradeFiatInput) || 0,
        paymentMethod: tradePaymentMethod,
      });
      setSelectedAd(null);
      setActiveOrderId(order.id);
      setFeedback({
        type: 'ok',
        text: `P2P Escrow order ${order.orderNumber} opened (${order.cryptoAmount} ${order.asset}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to create P2P order.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await onCreateAd({
        side: adSide,
        asset: adAsset,
        fiat: adFiat,
        pricePerUnit: Number.parseFloat(adPrice) || 1,
        availableCrypto: Number.parseFloat(adQty) || 100,
        minFiat: Number.parseFloat(adMinFiat) || 50,
        maxFiat: Number.parseFloat(adMaxFiat) || 5000,
        paymentMethods: adMethods,
        terms: adTerms,
      });
      setPostModalOpen(false);
      setFeedback({ type: 'ok', text: `Published P2P ${adSide} ${adAsset} ad to marketplace.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish P2P ad.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOrderStep = async (orderId: string, action: 'MARK_PAID' | 'RELEASE' | 'CANCEL') => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await onOrderAction(orderId, action);
      setFeedback({
        type: 'ok',
        text:
          action === 'MARK_PAID'
            ? 'Payment marked as sent. Ready for escrow release.'
            : action === 'RELEASE'
            ? 'Escrow released and wallet settled.'
            : 'P2P order canceled and escrow unlocked.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'P2P action failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-5 space-y-5">
      {/* Mode Switcher */}
      {onNavigate && (
        <TradingSuiteBar
          active="p2p"
          onSelect={(tab) => onNavigate(tab)}
          rightMeta={
            <span className="text-xs text-[#0ECB81] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> 0% Fee Escrow Protection
            </span>
          }
        />
      )}

      {/* Header + Post Ad */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-6 h-6 text-[#F0B90B]" />
            <h1 className="text-2xl font-bold text-[#EAECEF]">P2P Trading Marketplace</h1>
          </div>
          <p className="text-sm text-[#848E9C] mt-0.5">
            Buy and sell crypto directly with verified counterparties using Bank Wire, PayPal, SEPA, Wise, or Revolut.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPostModalOpen(true)}
          className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center gap-1.5 self-start sm:self-center"
        >
          <Plus className="w-4 h-4" /> Post P2P Ad
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl">
            <button
              type="button"
              onClick={() => setUserSide('BUY')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                userSide === 'BUY' ? 'bg-[#0ECB81] text-[#0B0E11]' : 'text-[#848E9C]'
              }`}
            >
              Buy Crypto
            </button>
            <button
              type="button"
              onClick={() => setUserSide('SELL')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                userSide === 'SELL' ? 'bg-[#F6465D] text-white' : 'text-[#848E9C]'
              }`}
            >
              Sell Crypto
            </button>
          </div>

          <div className="flex items-center gap-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl p-1">
            {ASSETS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAssetFilter(a)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                  assetFilter === a ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fiatFilter}
            onChange={(e) => setFiatFilter(e.target.value as P2PFiat | 'ALL')}
            className="h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
          >
            <option value="ALL">All Fiats</option>
            {FIATS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as P2PPaymentMethod | 'ALL')}
            className="h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
          >
            <option value="ALL">All Payment Methods</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Active P2P Escrow Room + Offers Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Merchant Offers Table */}
        <div className={`${orders.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'} bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden`}>
          <div className="px-5 py-3.5 border-b border-[#2B3139] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#EAECEF]">
              {userSide === 'BUY' ? 'Buy' : 'Sell'} {assetFilter} Offers ({filteredAds.length})
            </h2>
            <span className="text-xs text-[#848E9C] font-mono">
              Wallet: {formatQty(wallets.find((w) => w.asset === assetFilter)?.free ?? 0)} {assetFilter}
            </span>
          </div>

          {filteredAds.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#848E9C]">
              No P2P merchant offers match your current filters. Try switching fiat/payment filters or post your own ad.
            </div>
          ) : (
            <div className="divide-y divide-[#2B3139]">
              {filteredAds.map((ad) => (
                <div
                  key={ad.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#2B3139]/25"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#EAECEF]">{ad.merchantName}</span>
                      {ad.verified && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0ECB81]">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                      {ad.isUserAd && (
                        <span className="text-[11px] font-bold text-[#F0B90B]">(Your Ad)</span>
                      )}
                    </div>
                    <div className="text-xs text-[#848E9C] font-mono">
                      {ad.completedOrders.toLocaleString()} orders · {ad.completionRatePct}% completion · Window {ad.paymentWindowMin}m
                    </div>
                    <div className="text-xs text-[#EAECEF] font-mono">
                      Available: <span className="font-bold">{formatQty(ad.availableCrypto)} {ad.asset}</span> · Limit:{' '}
                      {ad.minFiat.toLocaleString()} – {ad.maxFiat.toLocaleString()} {ad.fiat}
                    </div>
                    <div className="text-[11px] text-[#F0B90B]">{ad.paymentMethods.join(' · ')}</div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-lg font-extrabold font-mono text-[#EAECEF]">
                        {ad.pricePerUnit.toLocaleString()} {ad.fiat}
                      </div>
                      <div className="text-[11px] text-[#848E9C]">per 1 {ad.asset}</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openOrderModal(ad)}
                      className={`px-5 py-2.5 rounded-xl font-bold text-xs transition-colors ${
                        userSide === 'BUY'
                          ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11]'
                          : 'bg-[#F6465D] hover:bg-[#F6465D]/90 text-white'
                      }`}
                    >
                      {userSide === 'BUY' ? `Buy ${ad.asset}` : `Sell ${ad.asset}`}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Active Escrow Trade Room & My P2P Orders */}
        {orders.length > 0 && (
          <div className="lg:col-span-4 space-y-4">
            {activeOrder && (
              <div className="bg-[#181A20] border border-[#F0B90B]/40 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-mono text-[#F0B90B]">{activeOrder.orderNumber}</div>
                    <h3 className="text-base font-bold text-[#EAECEF]">
                      {activeOrder.userSide} {activeOrder.cryptoAmount} {activeOrder.asset}
                    </h3>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-1 rounded ${
                      activeOrder.status === 'RELEASED'
                        ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                        : activeOrder.status === 'CANCELED'
                        ? 'bg-[#F6465D]/15 text-[#F6465D]'
                        : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                    }`}
                  >
                    {activeOrder.status}
                  </span>
                </div>

                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5 space-y-2 text-xs font-mono">
                  <div className="flex justify-between">
                    <span className="text-[#848E9C] font-sans">Counterparty</span>
                    <span className="text-[#EAECEF]">{activeOrder.merchantName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#848E9C] font-sans">Fiat Total</span>
                    <span className="text-[#EAECEF] font-bold">
                      {activeOrder.fiatAmount.toFixed(2)} {activeOrder.fiat}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#848E9C] font-sans">Gateway</span>
                    <span className="text-[#F0B90B]">{activeOrder.paymentMethod}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#848E9C] font-sans">Payment Ref</span>
                    <span className="text-[#EAECEF]">{activeOrder.paymentRef}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#848E9C] font-sans">Created</span>
                    <span className="text-[#848E9C]">{formatDateTime(activeOrder.createdAt)}</span>
                  </div>
                </div>

                {(activeOrder.status === 'ESCROW_LOCKED' || activeOrder.status === 'PAYMENT_SENT') && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#848E9C]">
                      <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                      <span>Escrow active — verify transfer reference before releasing.</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {activeOrder.status === 'ESCROW_LOCKED' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleOrderStep(activeOrder.id, 'MARK_PAID')}
                          className="h-9 rounded-lg bg-[#2B3139] hover:bg-[#474D57] text-[#EAECEF] text-xs font-bold"
                        >
                          Mark Paid
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleOrderStep(activeOrder.id, 'RELEASE')}
                        className="h-9 rounded-lg bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] text-xs font-bold"
                      >
                        Release Escrow
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleOrderStep(activeOrder.id, 'CANCEL')}
                        className="col-span-2 h-8 rounded-lg bg-[#F6465D]/15 hover:bg-[#F6465D]/25 text-[#F6465D] text-xs font-semibold"
                      >
                        Cancel Trade
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] text-xs font-bold text-[#EAECEF]">
                My P2P Escrow Orders ({orders.length})
              </div>
              <div className="divide-y divide-[#2B3139] max-h-64 overflow-y-auto">
                {orders.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setActiveOrderId(ord.id)}
                    className={`w-full text-left px-4 py-3 text-xs hover:bg-[#2B3139]/40 flex justify-between items-center ${
                      activeOrder?.id === ord.id ? 'bg-[#2B3139]/40' : ''
                    }`}
                  >
                    <div>
                      <div className="font-bold text-[#EAECEF]">
                        {ord.userSide} {ord.cryptoAmount} {ord.asset}
                      </div>
                      <div className="font-mono text-[11px] text-[#848E9C]">{ord.orderNumber}</div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-[#EAECEF]">
                        {ord.fiatAmount} {ord.fiat}
                      </div>
                      <div className="text-[10px] text-[#F0B90B]">{ord.status}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Open P2P Escrow Order */}
      {selectedAd && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setSelectedAd(null)}
        >
          <form
            onSubmit={handlePlaceOrder}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4"
          >
            <div>
              <div className="text-xs text-[#F0B90B] font-semibold">
                {userSide === 'BUY' ? 'Buy' : 'Sell'} {selectedAd.asset} via P2P Escrow
              </div>
              <h3 className="text-lg font-bold text-[#EAECEF] mt-0.5">{selectedAd.merchantName}</h3>
              <p className="text-xs text-[#848E9C] mt-1">{selectedAd.terms}</p>
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1">
                Amount in {selectedAd.fiat} ({selectedAd.minFiat} – {selectedAd.maxFiat})
              </label>
              <input
                type="number"
                step="any"
                min={selectedAd.minFiat}
                max={selectedAd.maxFiat}
                required
                value={tradeFiatInput}
                onChange={(e) => setTradeFiatInput(e.target.value)}
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1">Payment Method</label>
              <select
                value={tradePaymentMethod}
                onChange={(e) => setTradePaymentMethod(e.target.value as P2PPaymentMethod)}
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
              >
                {selectedAd.paymentMethods.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3 text-xs font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-[#848E9C] font-sans">Price</span>
                <span className="text-[#EAECEF]">
                  {selectedAd.pricePerUnit} {selectedAd.fiat}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C] font-sans">You {userSide === 'BUY' ? 'Receive' : 'Send'}</span>
                <span className="text-[#0ECB81] font-bold">
                  {((Number.parseFloat(tradeFiatInput) || 0) / selectedAd.pricePerUnit).toFixed(6)}{' '}
                  {selectedAd.asset}
                </span>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSelectedAd(null)}
                className="flex-1 h-10 rounded-xl bg-[#2B3139] text-xs font-bold text-[#EAECEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-10 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-xs font-bold text-[#0B0E11]"
              >
                {submitting ? 'Locking Escrow...' : 'Confirm Escrow Order'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Post New P2P Ad */}
      {postModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPostModalOpen(false)}
        >
          <form
            onSubmit={handlePublishAd}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-lg font-bold text-[#EAECEF]">Post P2P Merchant Ad</h3>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Merchant Side</label>
                <select
                  value={adSide}
                  onChange={(e) => setAdSide(e.target.value as P2PSide)}
                  className="w-full h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                >
                  <option value="SELL">SELL Crypto</option>
                  <option value="BUY">BUY Crypto</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Asset</label>
                <select
                  value={adAsset}
                  onChange={(e) => setAdAsset(e.target.value as P2PAsset)}
                  className="w-full h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                >
                  {ASSETS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Fiat</label>
                <select
                  value={adFiat}
                  onChange={(e) => setAdFiat(e.target.value as P2PFiat)}
                  className="w-full h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                >
                  {FIATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Fixed Price ({adFiat})</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={adPrice}
                  onChange={(e) => setAdPrice(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Total Quantity ({adAsset})</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={adQty}
                  onChange={(e) => setAdQty(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Min Order ({adFiat})</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={adMinFiat}
                  onChange={(e) => setAdMinFiat(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">Max Order ({adFiat})</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={adMaxFiat}
                  onChange={(e) => setAdMaxFiat(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1.5">Accepted Payment Gateways</label>
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_METHODS.map((pm) => {
                  const selected = adMethods.includes(pm);
                  return (
                    <button
                      key={pm}
                      type="button"
                      onClick={() =>
                        setAdMethods((prev) =>
                          prev.includes(pm)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== pm)
                              : prev
                            : [...prev, pm]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border ${
                        selected
                          ? 'bg-[#F0B90B]/15 border-[#F0B90B] text-[#F0B90B]'
                          : 'bg-[#0B0E11] border-[#2B3139] text-[#848E9C]'
                      }`}
                    >
                      {pm}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1">Settlement Terms</label>
              <input
                type="text"
                value={adTerms}
                onChange={(e) => setAdTerms(e.target.value)}
                className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPostModalOpen(false)}
                className="flex-1 h-10 rounded-xl bg-[#2B3139] text-xs font-bold text-[#EAECEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-10 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-xs font-bold text-[#0B0E11]"
              >
                {submitting ? 'Publishing...' : 'Publish Ad'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
