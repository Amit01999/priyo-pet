ALTER TABLE priyopet_workspace.data_requests ALTER COLUMN requested_by DROP NOT NULL;
ALTER TABLE priyopet_workspace.data_requests ADD COLUMN customer_requested_by uuid REFERENCES priyopet_identity.accounts(id);
ALTER TABLE priyopet_workspace.data_requests ADD CONSTRAINT workspace_privacy_request_actor
 CHECK((requested_by IS NULL)<>(customer_requested_by IS NULL));
CREATE UNIQUE INDEX workspace_open_customer_privacy_request
 ON priyopet_workspace.data_requests(customer_requested_by,kind)
 WHERE customer_requested_by IS NOT NULL AND status IN('review','approved');
