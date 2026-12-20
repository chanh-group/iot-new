ALTER TABLE "telemetry" ADD COLUMN "gas_raw" integer;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "gas_warmup" boolean;--> statement-breakpoint
ALTER TABLE "telemetry" ADD COLUMN "gas_alert_active" boolean;