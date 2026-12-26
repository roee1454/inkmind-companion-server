import { Injectable } from '@nestjs/common';
import type { PaymentKind, PaymentStatus } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { nameOfKey } from '../../../platform/storage/media-file.rules.js';
import type { ProjectFileDto, ProjectFilesDto } from '../projects.dto.js';
import { type FileRef, parseFileRef, refList } from './project-files.rules.js';

interface Payment {
  kind: PaymentKind;
  status: PaymentStatus;
  amount: number;
}

interface Wanted {
  ref: FileRef;
  payment?: Payment;
}

/**
 * The customer's files of a project (BC-072): the inspiration pictures of its requests and appointments, and
 * the payment receipts of its ledger and appointments, with links the app can show and save.
 */
@Injectable()
export class ProjectFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  async forProject(
    projectId: string,
    appointments: { id: string; referenceImages: unknown; paymentReceiptUrl: string | null }[],
  ): Promise<ProjectFilesDto> {
    const appointmentIds = appointments.map((a) => a.id);
    const [requests, payments, tagged] = await Promise.all([
      // A request that opened the project holds only its appointment (BC-190); one that is not booked yet names the project itself.
      this.prisma.bookingRequest.findMany({ where: { OR: [{ appointmentId: { in: appointmentIds } }, { projectId, appointmentId: null }] }, orderBy: { createdAt: 'asc' }, select: { details: true } }),
      this.prisma.payment.findMany({
        where: { projectId, receiptUrl: { not: null }, status: { not: 'voided' } },
        orderBy: { createdAt: 'asc' },
        select: { receiptUrl: true, kind: true, status: true, amount: true },
      }),
      // Staff tagged these in the chat as a picture or a receipt of one of the project's appointments.
      this.prisma.message.findMany({
        where: { appointmentId: { in: appointmentIds }, mediaCategory: { not: null }, mediaKey: { not: null } },
        orderBy: { timestamp: 'asc' },
        select: { id: true, mediaCategory: true },
      }),
    ]);
    const refs = (list: string[]): Wanted[] => list.flatMap((r) => (parseFileRef(r) ? [{ ref: parseFileRef(r)! }] : []));
    const byCategory = (c: string): Wanted[] => tagged.filter((m) => m.mediaCategory === c).map((m) => ({ ref: { messageId: m.id } }));
    const inspiration = [
      ...requests.flatMap((r) => refs(refList((r.details as { references?: unknown } | null)?.references))),
      ...appointments.flatMap((a) => refs(refList(a.referenceImages))),
      ...byCategory('inspiration'),
    ];
    const receipts = [
      ...payments.flatMap((p) => refs([p.receiptUrl!]).map((w) => ({ ...w, payment: { kind: p.kind, status: p.status, amount: p.amount } }))),
      ...appointments.flatMap((a) => refs(a.paymentReceiptUrl ? [a.paymentReceiptUrl] : [])),
      ...byCategory('verification'),
    ];
    const resolve = await this.resolver([...inspiration, ...receipts].map((w) => w.ref));
    // A file is one or the other: a receipt never also shows as an inspiration picture.
    const receiptKeys = new Set(receipts.flatMap((w) => resolve(w.ref)?.key ?? []));
    const pictures = inspiration.filter((w) => !receiptKeys.has(resolve(w.ref)?.key ?? ''));
    return { inspiration: await this.files(pictures, resolve), receipts: await this.files(receipts, resolve) };
  }

  /** Looks up every referenced message at once; a file whose download has not finished has no key yet. */
  private async resolver(refs: FileRef[]) {
    const ids = refs.flatMap((r) => ('messageId' in r ? [r.messageId] : []));
    const keys = refs.flatMap((r) => ('key' in r ? [r.key] : []));
    const rows = await this.prisma.message.findMany({
      where: { OR: [{ id: { in: ids } }, { mediaKey: { in: keys } }] },
      select: { id: true, mediaKey: true, mediaName: true, mediaMime: true, mediaWidth: true, mediaHeight: true, timestamp: true },
    });
    return (ref: FileRef) => {
      const row = 'key' in ref ? rows.find((m) => m.mediaKey === ref.key) : rows.find((m) => m.id === ref.messageId);
      const key = 'key' in ref ? ref.key : row?.mediaKey;
      return key ? { key, row } : null;
    };
  }

  /** In order, each file once (a picture filed both on the request and on the appointment shows once). */
  private async files(wanted: Wanted[], resolve: Awaited<ReturnType<ProjectFilesService['resolver']>>): Promise<ProjectFileDto[]> {
    const seen = new Set<string>();
    const out: ProjectFileDto[] = [];
    for (const w of wanted) {
      const found = resolve(w.ref);
      if (!found || seen.has(found.key)) continue;
      seen.add(found.key);
      const { key, row } = found;
      const name = row?.mediaName ?? nameOfKey(key);
      out.push({
        url: await this.storage.signedUrl(key),
        downloadUrl: await this.storage.signedUrl(key, undefined, name),
        name,
        mime: row?.mediaMime ?? null,
        width: row?.mediaWidth ?? null,
        height: row?.mediaHeight ?? null,
        receivedAt: row?.timestamp.toISOString() ?? null,
        payment: w.payment ?? null,
      });
    }
    return out;
  }
}
