ALTER TABLE "nodes" ADD COLUMN "node_id" varchar(128);--> statement-breakpoint
UPDATE "nodes" SET "node_id" = "id"::text WHERE "node_id" IS NULL;--> statement-breakpoint
ALTER TABLE "nodes" ALTER COLUMN "node_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_node_id_unique" UNIQUE("node_id");--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_node_id_format" CHECK ("nodes"."node_id" ~ '^[a-z0-9-]+$');