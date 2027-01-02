-- Two indexes for questions that Sales, Accounting and the payment rule ask for every bill they touch:
--   "is this invoice a till bill?"              PosTransaction.linkedInvoiceId
--   "which credit and debit notes does it have?"  Invoice.originalInvoiceId
-- Without them the first question reads every till bill of the shop, and the second reads every credit
-- and debit note of every shop.
-- A new installation gets the same indexes from PosEntities.xml and SalesEntities.xml. Moqui does not add
-- an index to a table that already exists, so apply this once to an existing database. It can run while
-- the old version is still up, before the restart. It does not block sales and changes no row.
-- Safe to re-run.
--
-- Do NOT wrap this in BEGIN and COMMIT, and do not run it with psql --single-transaction or as one
-- psql -c string: CREATE INDEX CONCURRENTLY cannot run inside a transaction. Pipe the file into psql.
CREATE INDEX CONCURRENTLY IF NOT EXISTS pos_tx_linked_invoice ON pos_transaction (linked_invoice_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS invoice_original_invoice ON invoice (original_invoice_id);

-- Both must show t. If one shows f, its build was interrupted: run
--   DROP INDEX CONCURRENTLY IF EXISTS <that index name>;
-- and then this file again.
SELECT c.relname AS index_name, i.indisvalid AS is_valid
FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname IN ('pos_tx_linked_invoice', 'invoice_original_invoice')
ORDER BY 1;
