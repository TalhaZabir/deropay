'use client';

import React from 'react';
import { CheckCircle2, Download, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { getApiBaseUrl, getStoredTokens } from '@/lib/api';

export interface ReceiptData {
  transactionId: string;
  referenceNo: string;
  txnType: string;
  status: string;
  amount: string;
  fee: string;
  currency: string;
  txnTime: string;
  extraLabel?: string;
}

export function ReceiptModal({
  receipt,
  onClose,
}: {
  receipt: ReceiptData | null;
  onClose: () => void;
}) {
  const { formatMoney } = useApp();
  if (!receipt) return null;

  const handleDownloadPdf = async () => {
    const { accessToken } = getStoredTokens();
    const res = await fetch(
      `${getApiBaseUrl()}/transactions/${receipt.transactionId}/receipt.pdf`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DeroPay-Receipt-${receipt.referenceNo}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="dp-card w-full max-w-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-emerald-600 font-bold">
            <CheckCircle2 className="w-6 h-6" />
            <span>Transaction Successful</span>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-black/5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-xl bg-[var(--dp-primary-soft)] text-center">
          <div className="text-xs text-[var(--dp-muted)] uppercase tracking-wider">
            {receipt.txnType.replace(/_/g, ' ')}
          </div>
          <div className="text-3xl font-extrabold text-[var(--dp-primary)] tabular-nums mt-1">
            {formatMoney(receipt.amount, receipt.currency)}
          </div>
          <div className="text-xs text-[var(--dp-muted)] mt-1">
            Fee: {formatMoney(receipt.fee, receipt.currency)}
          </div>
        </div>

        <div className="space-y-2 text-sm border-t border-[var(--dp-border)] pt-3">
          <div className="flex justify-between">
            <span className="text-[var(--dp-muted)]">Reference No</span>
            <span className="font-mono font-semibold text-xs">{receipt.referenceNo}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--dp-muted)]">Status</span>
            <span className="font-semibold text-emerald-600">{receipt.status}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--dp-muted)]">Time</span>
            <span>{new Date(receipt.txnTime).toLocaleString()}</span>
          </div>
          {receipt.extraLabel && (
            <div className="flex justify-between">
              <span className="text-[var(--dp-muted)]">Details</span>
              <span className="font-medium text-right">{receipt.extraLabel}</span>
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <button
            onClick={handleDownloadPdf}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-[var(--dp-primary)] text-[var(--dp-primary)] font-semibold text-sm hover:bg-[var(--dp-primary-soft)]"
          >
            <Download className="w-4 h-4" />
            PDF Receipt
          </button>
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-semibold text-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
