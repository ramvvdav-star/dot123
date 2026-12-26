import { supabase } from '../lib/supabase';
import type { FeeReceipt, OfflinePayment, PaymentTransactionRecord } from '../types/school';

export function mapLiveReceipt(row: Record<string, unknown>): FeeReceipt {
  return { ...row, payment_transaction_id:row.transaction_id, fee_category_snapshot:row.fee_category_label,
    confirmed_by_name_snapshot:row.confirmed_by_name,confirmed_at_snapshot:row.confirmed_at } as unknown as FeeReceipt;
}
export function mapLiveTransaction(row: Record<string, unknown>): PaymentTransactionRecord {
  const channel=String(row.channel);
  const method = channel.includes('UPI')?'UPI':channel.includes('Cash')?'Cash':channel.includes('Cheque')?'Cheque':channel.includes('Bank Transfer')?'Bank Transfer':channel==='Online Gateway'?'Online Gateway':'Other';
  const status=String(row.status);
  return {...row,channel:channel==='Online Gateway'?'online_gateway':channel==='Online UPI'?'upi_manual':'offline_counter',payment_method:method,
    reference_number:row.external_reference,webhook_verified:row.gateway_signature_verified,
    confirmed_by_id:row.recorded_by_id,confirmed_by_role:row.recorded_by_role,
    locked_at:row.confirmed_at,cheque_number:'',bank_name:'',supporting_doc_name:'',
    gateway_name:row.gateway_name||'',gateway_order_id:row.gateway_order_id||'',gateway_payment_id:row.gateway_payment_id||'',
    status:status==='confirmed'?'Confirmed':status==='bounced'?'Bounced':status==='pending'?(method==='Cheque'?'Pending Clearance':'Pending'):'Failed'} as unknown as PaymentTransactionRecord;
}
export async function runLivePayment(action: 'approve_upi'|'record_offline'|'clear_cheque'|'bounce_cheque', sourceId: string, input: Record<string, unknown> = {}) {
  if (!supabase) throw new Error('Live database is not configured.');
  const {data,error}=await supabase.rpc('ris_manual_payment_atomic',{p_action:action,p_source_id:sourceId,p_input:input});
  if(error) throw new Error(error.message);
  return {receipt:data?.receipt?mapLiveReceipt(data.receipt):null,offlinePayment:data?.offlinePayment as OfflinePayment|undefined};
}
