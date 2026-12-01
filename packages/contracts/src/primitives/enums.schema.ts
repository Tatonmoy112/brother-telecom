import { DEVICE_STATUSES, SALE_STATUSES } from "@bt/domain";
import { z } from "zod";

// Built from the domain's own lists: a status added there is accepted here without a second edit.

export const deviceStatusSchema = z.enum(DEVICE_STATUSES);

export const saleStatusSchema = z.enum(SALE_STATUSES);
