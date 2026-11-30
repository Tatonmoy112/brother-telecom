# 14a. Client sign-off sheet

**For:** the Owner of Brother Telecom. **From:** the project team. **Date sent:** ____________

We have designed your system from the demo you approved. In 30 places we had to assume what you want. For each one, the table shows what we will build if you do not tell us otherwise.

Please tick **Accept** or write what you want instead, then sign the last page. You can also answer by message; we will record it.

The full wording and the reason behind each question are in [14-decisions-and-open-questions.md](14-decisions-and-open-questions.md). This sheet is generated from that log.

## Critical (9)

Needed first. These change how your invoices, money reports and opening stock work. We cannot fix the database design until they are answered.

| No. | Question | If you do not choose, we will build | Your decision |
|---|---|---|---|
| Q-01 | Should invoices show VAT or any tax? Is a BIN or Mushak invoice format required? | No tax in v1. Invoice layout as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-02 | Is there a time limit for customer returns? May staff process returns, or only the Owner? | No enforced window; Owner only | ☐ Accept ☐ Instead: ________________ |
| Q-03 | In an exchange, how is a price difference settled? Can a replacement sale be cancelled? | Same as the demo. A replacement sale is reversed only by returning its device | ☐ Accept ☐ Instead: ________________ |
| Q-04 | Should written-off phones and supplier refunds below cost appear as losses in profit reporting? | Yes: a separate "Stock losses" figure in the Gross Profit report. Gross profit on sales is unchanged | ☐ Accept ☐ Instead: ________________ |
| Q-05 | When a returned phone is refunded for less than the customer paid, how is the kept amount reported? | The return reverses the line's revenue and cost in full; the kept amount is reported as "Return fees retained" | ☐ Accept ☐ Instead: ________________ |
| Q-13 | Is existing stock loaded at go-live, and what data exists for it (IMEI, supplier, cost)? | Yes, by Excel template, recorded as one "opening stock" purchase per supplier | ☐ Accept ☐ Instead: ________________ |
| Q-14 | Are past sales or the existing customer list imported? | No past sales. Customer list optional, by CSV | ☐ Accept ☐ Instead: ________________ |
| Q-15 | What invoice prefix and starting number apply at go-live? | Client supplies; otherwise BT-01001 as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-25 | For phones already in stock at go-live, what if the original supplier or the cost is not known? | Cost is required for every phone (the Owner's best documented figure). Supplier may be left empty; such a phone cannot be returned to a supplier through the system | ☐ Accept ☐ Instead: ________________ |

## High (15)

Needed before we build the screen or rule concerned.

| No. | Question | If you do not choose, we will build | Your decision |
|---|---|---|---|
| Q-06 | What is the target price: a minimum the staff may not go below, or guidance? | Guidance only. Staff see it. The Sales report flags sales below target for the Owner | ☐ Accept ☐ Instead: ________________ |
| Q-07 | For Bank transfer and Mobile wallet, should the provider and transaction ID be recorded? | Optional on sales and on refunds; never required | ☐ Accept ☐ Instead: ________________ |
| Q-08 | Which fields are required for a customer, a supplier and a variant? | Customer and supplier: name, mobile, address always required. Variant: ROM, RAM, colour required; region optional | ☐ Accept ☐ Instead: ________________ |
| Q-09 | Should the purchase form capture IMEI 2, serial number, condition and warranty? | IMEI 2 optional on the form. Condition fixed to "New". Serial not captured | ☐ Accept ☐ Instead: ________________ |
| Q-10 | Is warranty a period per phone, or only the text printed on the invoice? | Shop-wide warranty text from settings, copied onto each sale | ☐ Accept ☐ Instead: ________________ |
| Q-11 | Must a supplier's bill number be unique? | Unique per supplier | ☐ Accept ☐ Instead: ________________ |
| Q-16 | How many people use the system, and do they share a computer? | Up to 10 named accounts, no shared logins, 12-hour idle timeout | ☐ Accept ☐ Instead: ________________ |
| Q-18 | Which printers are used: A4 only, or thermal receipt printers too? | A4 and PDF only, as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-19 | Must the system work without internet? | No. Online only, with a clear "connection lost" state and safe retry | ☐ Accept ☐ Instead: ________________ |
| Q-20 | How much data loss and downtime is acceptable, how long are backups kept, and who is alerted? | Lose at most 15 minutes of data; restore within 4 hours; 30-day backups; alerts to Owner and developer | ☐ Accept ☐ Instead: ________________ |
| Q-21 | Who owns the hosting account and domain, and what is the monthly budget? | Client-owned accounts; one small server plus managed database | ☐ Accept ☐ Instead: ________________ |
| Q-26 | When a customer asks for their personal details to be removed, what must happen, and how long must invoices be kept? | The customer record is redacted (address, email and notes cleared, record made inactive). Issued invoices, audit history and existing backups keep their copies | ☐ Accept ☐ Instead: ________________ |
| Q-28 | Can two customers share one mobile number (for example family members)? | No. One customer per mobile number | ☐ Accept ☐ Instead: ________________ |
| Q-29 | After an internet or system outage, may the Owner enter the sales that were written on paper, with the date they really happened? | Yes. Owner only, up to 7 days back, with the paper invoice number and a reason, recorded in the audit history | ☐ Accept ☐ Instead: ________________ |
| Q-30 | After go-live, who owns the hosting and domain accounts, who receives alerts, who checks backups, who handles incidents, and what are the warranty and support terms? | Client owns the accounts and pays hosting; the developer receives alerts and handles incidents during an agreed warranty period; terms are written into the contract | ☐ Accept ☐ Instead: ________________ |

## Normal (6)

Small points. Needed before you test the system.

| No. | Question | If you do not choose, we will build | Your decision |
|---|---|---|---|
| Q-24 | May the Owner edit or void a purchase entered by mistake? | No edit. Same as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-12 | Are attribute lists needed beyond ROM, RAM, colour and region? | No. The custom-attribute setting is dropped | ☐ Accept ☐ Instead: ________________ |
| Q-17 | Should stock-verification results be saved with a discrepancy report? Does the shop buy used phones or accept trade-ins? | Verification sessions are saved. No used phones or trade-ins in v1 | ☐ Accept ☐ Instead: ________________ |
| Q-23 | May staff see target price, and all customers or only their own? | Same as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-22 | Is the interface English only? | English only, as the demo | ☐ Accept ☐ Instead: ________________ |
| Q-27 | When a phone is returned, may either of its IMEIs be used to confirm it is the right phone? | Yes, either recorded IMEI is accepted, and the system records which one was used | ☐ Accept ☐ Instead: ________________ |

## Three things we ask you to acknowledge

These are not questions with alternatives we can build cheaply. They are consequences of choices already made, and we want you to know them.

| | Statement | Initial |
|---|---|---|
| 1 | **One server.** The system runs on one application server. If it fails, the shop cannot use the system until it is rebuilt, which can take up to 4 hours; your data is not lost. During that time you trade from the paper outage book. A second server with automatic takeover is possible at a higher monthly cost | ______ |
| 2 | **Staff who enter purchases** see the names, mobile numbers and addresses of your suppliers, and the prices of the purchases they enter. Staff who only sell see none of this | ______ |
| 3 | **Removing a customer's details** clears them from the customer list, but invoices already issued keep the name, mobile and address printed on them, because an invoice is a financial record | ______ |

## Signature

I have read the questions above. Where I ticked Accept, or left a row empty, the team may build what is written in the third column.

| | |
|---|---|
| Name | ______________________________ |
| Role | ______________________________ |
| Signature | ______________________________ |
| Date | ______________________________ |

Received by the project team: ______________________ Date: ____________
