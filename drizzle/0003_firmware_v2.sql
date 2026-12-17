CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"alert_id" varchar(256) NOT NULL,
	"type" varchar(32) NOT NULL,
	"severity" varchar(16) NOT NULL,
	"uptime_ms" bigint NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerts_node_alert_id_unique" UNIQUE("node_id","alert_id")
);
--> statement-breakpoint
CREATE TABLE "command_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"user_id" uuid,
	"request_id" varchar(64) NOT NULL,
	"command" jsonb NOT NULL,
	"source" varchar(16) NOT NULL,
	"status" varchar(16) NOT NULL,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "config_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"request_id" varchar(64) NOT NULL,
	"interval_sec" integer NOT NULL,
	"status" varchar(16) NOT NULL,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "node_presence" (
	"node_id" uuid PRIMARY KEY NOT NULL,
	"online" boolean NOT NULL,
	"retained" boolean NOT NULL,
	"interval_sec" integer,
	"fan_mode" varchar(16),
	"ip" varchar(45),
	"firmware" varchar(128),
	"uptime_ms" integer,
	"reason" varchar(64),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "indoor_absolute_humidity_gm3" real;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "outdoor_temperature_c" real;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "outdoor_humidity_pct" real;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "outdoor_absolute_humidity_gm3" real;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "fan_mode" text;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "fan_status" text;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command_history" ADD CONSTRAINT "command_history_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command_history" ADD CONSTRAINT "command_history_user_id_auth_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_history" ADD CONSTRAINT "config_history_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_history" ADD CONSTRAINT "config_history_user_id_auth_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "node_presence" ADD CONSTRAINT "node_presence_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alerts_node_received_at_idx" ON "alerts" USING btree ("node_id","received_at");--> statement-breakpoint
CREATE INDEX "command_history_node_created_idx" ON "command_history" USING btree ("node_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "command_history_node_request_uq" ON "command_history" USING btree ("node_id","request_id");--> statement-breakpoint
CREATE INDEX "config_history_node_created_idx" ON "config_history" USING btree ("node_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "config_history_node_request_uq" ON "config_history" USING btree ("node_id","request_id");--> statement-breakpoint
CREATE INDEX "node_presence_received_at_idx" ON "node_presence" USING btree ("received_at");