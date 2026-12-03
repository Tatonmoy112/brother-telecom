import { SUGGESTION_LISTS } from "@bt/contracts";
import type {
  BusinessSettingsUpdate,
  InventorySettingsUpdate,
  InvoicingSettingsUpdate,
  LookupsResponse,
  SettingsResponse,
  SuggestionList,
} from "@bt/contracts";
import { mergeSuggestions } from "@bt/domain";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { changeInvoiceCounter, readInvoiceCounter } from "../../../platform/numbering/numbering.js";
import { AuditService } from "../../audit/services/audit.service.js";
import { VariantsService } from "../../catalog/services/variants.service.js";
import { FilesService } from "../../files/services/files.service.js";
import {
  findSettings,
  replaceSuggestions,
  saveSettings,
} from "../repositories/settings.repository.js";
import type { SettingsColumns, StoredSettings } from "../repositories/settings.repository.js";

import { changeOf, isUnchanged } from "./settings-changes.js";
import type { Change } from "./settings-changes.js";

/** The user making an edit. */
type Actor = { readonly id: string };

/** An edit names the version it was made against (`If-Match`). */
type Edit<Body> = { readonly actor: Actor; readonly version: number; readonly body: Body };

/** What the work of one edit is given. */
type Step = { readonly tx: Tx; readonly current: SettingsResponse; readonly now: Date };

/** The settings as stored and the invoice counter, as the three sections the screen shows. */
const toResponse = (
  stored: StoredSettings,
  counter: { readonly prefix: string; readonly nextValue: bigint },
): SettingsResponse => ({
  version: stored.version,
  business: {
    name: stored.name,
    phone: stored.phone,
    address: stored.address,
    logoFileId: stored.logoFileId,
    // Fixed by the table's checks (SRS §12): shown, never changed.
    currency: "BDT",
    timezone: "Asia/Dhaka",
  },
  invoicing: {
    invoicePrefix: counter.prefix,
    nextInvoiceNumber: Number(counter.nextValue),
    warrantyText: stored.warrantyText,
    termsText: stored.termsText,
    staffPriceLimitPercent: stored.staffPriceLimitPercent,
  },
  inventory: {
    lowStockThreshold: stored.lowStockThreshold,
    agingDays: [...stored.agingDays],
    suggestions: {
      storage: [...stored.suggestions.storage],
      ram: [...stored.suggestions.ram],
      color: [...stored.suggestions.color],
      region: [...stored.suggestions.region],
    },
  },
});

/**
 * The shop's settings (docs/08-lld.md §5; SRS §12, FR-SET-001 to 004). There is one row of
 * settings with one version for all three sections: an edit names the version it was made
 * against, and an edit that changes nothing writes nothing.
 */
@Injectable()
export class SettingsService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing the settings need
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(VariantsService) private readonly variants: VariantsService,
  ) {}

  read(): Promise<SettingsResponse> {
    return this.database.snapshot((tx) => this.readIn(tx));
  }

  /**
   * What every signed-in user's forms need, and nothing else of the settings. Each suggestion
   * list is the Owner's list followed by the values the active variants use (SRS FR-CAT-007):
   * the catalog is asked for those, in the same snapshot.
   */
  async lookups(): Promise<LookupsResponse> {
    const { stored, used } = await this.database.snapshot(async (tx) => ({
      stored: await findSettings(tx),
      used: await this.variants.usedAttributeValues(tx),
    }));
    return {
      businessName: stored.name,
      suggestions: {
        storage: mergeSuggestions(stored.suggestions.storage, used.storage),
        ram: mergeSuggestions(stored.suggestions.ram, used.ram),
        color: mergeSuggestions(stored.suggestions.color, used.color),
        region: mergeSuggestions(stored.suggestions.region, used.region),
      },
      today: this.clock.today(),
    };
  }

  updateBusiness(edit: Edit<BusinessSettingsUpdate>): Promise<SettingsResponse> {
    return this.change(edit, async (step) => {
      const { name, phone, address, logoFileId } = step.current.business;
      const change = changeOf({ name, phone, address, logoFileId }, edit.body);
      if (isUnchanged(change)) {
        return false;
      }
      await this.assertIsLogo(step.tx, change.after.logoFileId);
      await this.save(step, edit, change.after);
      await this.record(step.tx, "settings.business", change);
      return true;
    });
  }

  /**
   * The texts printed on new invoices, the staff price limit, and the invoice prefix and next
   * number. A change of the prefix or the number is what `settings.invoicing` records: the
   * nightly check R-08 reads that entry as the start of a new run of numbers, so a change of the
   * texts alone must not write it.
   */
  updateInvoicing(edit: Edit<InvoicingSettingsUpdate>): Promise<SettingsResponse> {
    return this.change(edit, async (step) => {
      const { invoicePrefix, nextInvoiceNumber, ...terms } = step.current.invoicing;
      const { invoicePrefix: prefix, nextInvoiceNumber: next, ...wanted } = edit.body;
      const termsChange = changeOf(terms, wanted);
      const numbering = changeOf(
        { invoicePrefix, nextInvoiceNumber },
        {
          invoicePrefix: prefix,
          nextInvoiceNumber: next,
        },
      );
      if (isUnchanged(termsChange) && isUnchanged(numbering)) {
        return false;
      }
      // The settings row first; the counter row is the last lock (document 06 §7, step 3).
      await this.save(step, edit, termsChange.after);
      if (!isUnchanged(termsChange)) {
        await this.record(step.tx, "settings.invoice_terms", termsChange);
      }
      if (!isUnchanged(numbering)) {
        await this.renumber(step.tx, numbering.after);
      }
      return true;
    });
  }

  updateInventory(edit: Edit<InventorySettingsUpdate>): Promise<SettingsResponse> {
    return this.change(edit, async (step) => {
      const { lowStockThreshold, agingDays, suggestions } = step.current.inventory;
      const { suggestions: wantedLists, ...wanted } = edit.body;
      const numbers = changeOf({ lowStockThreshold, agingDays }, wanted);
      const lists = changeOf(suggestions, wantedLists ?? {});
      if (isUnchanged(numbers) && isUnchanged(lists)) {
        return false;
      }
      const { lowStockThreshold: threshold, agingDays: days } = numbers.after;
      await this.save(step, edit, {
        ...(threshold === undefined ? {} : { lowStockThreshold: threshold }),
        ...(days === undefined
          ? {}
          : { agingDays1: days[0], agingDays2: days[1], agingDays3: days[2] }),
      });
      for (const list of SUGGESTION_LISTS) {
        await this.replaceList(step.tx, list, lists.after[list]);
      }
      const listsChanged = isUnchanged(lists) ? {} : { suggestions: lists.before };
      const listsNow = isUnchanged(lists) ? {} : { suggestions: lists.after };
      await this.record(step.tx, "settings.inventory", {
        before: { ...numbers.before, ...listsChanged },
        after: { ...numbers.after, ...listsNow },
      });
      return true;
    });
  }

  /**
   * One edit in one transaction. The version is checked against what is stored; the work says
   * whether it changed anything, and the answer is the settings as they are afterwards.
   */
  private change<Body>(
    edit: Edit<Body>,
    work: (step: Step) => Promise<boolean>,
  ): Promise<SettingsResponse> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await this.readIn(tx);
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      return (await work({ tx, current, now })) ? this.readIn(tx) : current;
    });
  }

  /** A logo is an uploaded image with the purpose `logo`; the files module knows. */
  private async assertIsLogo(tx: Tx, fileId: string | null | undefined): Promise<void> {
    if (fileId === undefined || fileId === null) {
      return;
    }
    if (!(await this.files.isImage(tx, fileId, "logo"))) {
      throw new AppError("VALIDATION_FAILED", [{ path: "logoFileId", code: "VALIDATION_FAILED" }]);
    }
  }

  private async readIn(tx: Tx): Promise<SettingsResponse> {
    return toResponse(await findSettings(tx), await readInvoiceCounter(tx));
  }

  /** Writes the row and raises the version: every edit that changes anything does, whatever it changes. */
  private async save(step: Step, edit: Edit<unknown>, columns: SettingsColumns): Promise<void> {
    const isSaved = await saveSettings(step.tx, {
      version: edit.version,
      columns,
      actorId: edit.actor.id,
      now: step.now,
    });
    if (!isSaved) {
      // Changed by another request between the read and the write.
      throw new AppError("STALE_VERSION");
    }
  }

  /**
   * Sets the invoice prefix and next number (SRS FR-SAL-019). Refused when the number is not above
   * every number already used with that prefix: the next sale would fail on it.
   */
  private async renumber(
    tx: Tx,
    wanted: { readonly invoicePrefix?: string; readonly nextInvoiceNumber?: number },
  ): Promise<void> {
    const changed = await changeInvoiceCounter(tx, {
      prefix: wanted.invoicePrefix,
      nextValue:
        wanted.nextInvoiceNumber === undefined ? undefined : BigInt(wanted.nextInvoiceNumber),
    });
    if (changed === "in_use") {
      throw new AppError("INVOICE_NUMBER_IN_USE");
    }
    const asRecorded = (counter: { prefix: string; nextValue: bigint }): object => ({
      invoicePrefix: counter.prefix,
      nextInvoiceNumber: Number(counter.nextValue),
    });
    await this.record(tx, "settings.invoicing", {
      before: asRecorded(changed.before),
      after: asRecorded(changed.after),
    });
  }

  private async replaceList(
    tx: Tx,
    list: SuggestionList,
    values: readonly string[] | undefined,
  ): Promise<void> {
    if (values !== undefined) {
      await replaceSuggestions(tx, { list, values, newId: this.newId });
    }
  }

  private async record(tx: Tx, action: string, change: Change<object>): Promise<void> {
    await this.audit.record(tx, {
      action,
      entityType: "settings",
      reference: "",
      before: change.before,
      after: change.after,
    });
  }
}
