CREATE TABLE "telemetry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"uptime_ms" bigint NOT NULL,
	"temperature_c" real NOT NULL,
	"humidity_pct" real NOT NULL,
	"fan_on" boolean NOT NULL,
	"led_on" boolean NOT NULL,
	"buzzer_on" boolean NOT NULL,
	"alert_active" boolean NOT NULL,
	"interval_sec" integer NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telemetry_node_received_at_idx" ON "telemetry" USING btree ("node_id","received_at");