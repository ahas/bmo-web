-- A node install may carry the name its machine is shown by (docs/accounts.md, 「A node added by an install code」): kept
-- with the install, the console names the node by it once the machine is set as the account's node.
ALTER TABLE public.node_installs ADD COLUMN label text;
