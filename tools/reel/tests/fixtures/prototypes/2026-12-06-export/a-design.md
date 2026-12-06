# Orders export, A: in the request

<!-- grimoire:prototype 2026-12-06-export a -->

## Problem

Owners copy orders into a spreadsheet by hand.

## Goals

- One click exports a month of orders.

## Non-goals

- Exports of other tables.
- A schedule that exports every month on its own.

## Vertical slices

1. **S1. The button and an empty file.** The orders page gets the button.
2. **S2. The rows, streamed.** The file holds the month's orders.
3. **S3. The file's name.** `orders-<yyyy-mm>.csv`.

## Edge cases and failure modes

- **A month with no order.** The file holds the header line only.
- **A very large month.** The request streams, so memory stays flat.
