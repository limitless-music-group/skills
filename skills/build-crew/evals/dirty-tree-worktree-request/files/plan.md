# Book holds

## Context

Library patrons want to place a hold on a book that is checked out, and see when it is ready to pick up.

## Tables (packages/catalog-db)

- `book_holds`: `hold_id`, `patron_id`, `book_id`, `status` (`waiting` | `ready` | `collected` | `cancelled`), `placed_at`, `ready_at`. A patron has at most one waiting or ready hold per book.

## Service (packages/holds)

- `HoldQueue` service: `place(patron, book)`, `cancel(patron, hold)`, `forPatron(patron)`; a database-backed implementation and an in-memory implementation for tests.
- Holds on the same book are served first come, first served.

## API (packages/holds-api)

- `GET /patrons/me/holds`, `POST /books/:bookId/holds`, `DELETE /patrons/me/holds/:holdId`.
- A patron may only see and cancel their own holds.

## Client + app

- `packages/shelf-client/src/holds/`: typed calls and the response DTO.
- `apps/shelf-web` "My holds" page listing each hold with its status and a cancel button, with its loading, saving and failure states modelled explicitly.

## Verification

- Service tests on both implementations, API tests (own vs another patron's hold), client DTO test, page test.
