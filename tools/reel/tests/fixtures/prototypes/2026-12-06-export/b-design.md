# Orders export, B: a background job

<!-- grimoire:prototype 2026-12-06-export b -->

## Problem

Owners copy orders into a spreadsheet by hand.

## Goals

- One click exports a month of orders.

## Non-goals

- Exports of other tables.
- A schedule that exports every month on its own.

## Vertical slices

1. **S1. The button and an empty file.** The orders page gets the button.
2. **S2. The job.** A queue builds the file.
3. **S3. The email.** The owner gets a link.
4. **S4. The file's name.** `orders-<yyyy-mm>.csv`.

## Edge cases and failure modes

- **A month with no order.** The file holds the header line only.
- **The queue is down.** The owner is told to try later.
