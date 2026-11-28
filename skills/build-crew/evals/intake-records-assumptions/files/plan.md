# Overdue fines

## Goal

Charge patrons a fine when they return a book late, and let librarians waive it.

## Storage (packages/catalog-db)

- A `fines` table: patron, loan, amount, status, created_at.

## Charging (packages/lending)

- Charge a fine when a loan is returned after its due date.

## Waiving (packages/lending-api)

- `POST /fines/:fineId/waive`.

## Display (apps/shelf-web)

- Show patrons their unpaid fines.
