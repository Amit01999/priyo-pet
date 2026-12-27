import { generateInvoicePdf } from '../../../services/pdf.service.js';
import type { CommerceRepository, CommerceSession } from '../commerce/repository.js';
import { commerceOrderReads } from './reads.js';

export function shopInvoiceDocuments(repository: CommerceRepository) {
  const orders = commerceOrderReads(repository);
  return async (actor: CommerceSession, id: string) => {
    const { order, customer } = await orders.invoice(actor, id);
    const safeNumber = order.orderNumber.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120) || order._id;
    return { body: await generateInvoicePdf(order, customer), headers: {
      'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="invoice-${safeNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    } };
  };
}
