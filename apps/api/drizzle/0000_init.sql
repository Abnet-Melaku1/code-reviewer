CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "citations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "citations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"review_comment_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"code_chunk_id" bigint,
	"convention_id" bigint,
	"diff_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_citations_target_matches_kind" CHECK (("citations"."kind" = 'code_chunk' and "citations"."convention_id" is null and "citations"."diff_ref" is null)
        or ("citations"."kind" = 'convention' and "citations"."code_chunk_id" is null and "citations"."diff_ref" is null)
        or ("citations"."kind" = 'diff_hunk' and "citations"."code_chunk_id" is null and "citations"."convention_id" is null))
);
--> statement-breakpoint
CREATE TABLE "code_chunks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "code_chunks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"indexed_file_id" bigint NOT NULL,
	"symbol_kind" text NOT NULL,
	"symbol_name" text,
	"start_line" integer NOT NULL,
	"end_line" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"token_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_code_chunks_symbol_kind" CHECK ("code_chunks"."symbol_kind" in ('function', 'class', 'method', 'module', 'block', 'other')),
	CONSTRAINT "ck_code_chunks_lines" CHECK ("code_chunks"."start_line" >= 1 and "code_chunks"."end_line" >= "code_chunks"."start_line")
);
--> statement-breakpoint
CREATE TABLE "conventions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conventions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"repository_id" bigint NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"example_code" text,
	"source" text NOT NULL,
	"confidence" double precision NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_conventions_source" CHECK ("conventions"."source" in ('inferred', 'from_review', 'user_defined')),
	CONSTRAINT "ck_conventions_confidence" CHECK ("conventions"."confidence" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "indexed_files" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "indexed_files_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"repository_id" bigint NOT NULL,
	"path" text NOT NULL,
	"language" text NOT NULL,
	"blob_sha" text NOT NULL,
	"chunk_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_indexed_files_repository_id_path" UNIQUE("repository_id","path"),
	CONSTRAINT "ck_indexed_files_language" CHECK ("indexed_files"."language" in ('python', 'typescript', 'javascript', 'go', 'rust', 'java'))
);
--> statement-breakpoint
CREATE TABLE "pull_requests" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pull_requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"repository_id" bigint NOT NULL,
	"number" integer NOT NULL,
	"head_sha" text NOT NULL,
	"base_sha" text NOT NULL,
	"title" text NOT NULL,
	"author" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_pull_requests_repository_id_number" UNIQUE("repository_id","number"),
	CONSTRAINT "ck_pull_requests_state" CHECK ("pull_requests"."state" in ('open', 'closed', 'merged'))
);
--> statement-breakpoint
CREATE TABLE "repositories" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "repositories_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"github_installation_id" bigint NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"default_branch" text NOT NULL,
	"index_status" text DEFAULT 'pending' NOT NULL,
	"indexed_commit_sha" text,
	"last_indexed_at" timestamp with time zone,
	"posting_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_repositories_owner_name" UNIQUE("owner","name"),
	CONSTRAINT "ck_repositories_index_status" CHECK ("repositories"."index_status" in ('pending', 'indexing', 'ready', 'error'))
);
--> statement-breakpoint
CREATE TABLE "review_comments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "review_comments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"review_id" bigint NOT NULL,
	"file_path" text NOT NULL,
	"line" integer NOT NULL,
	"side" text NOT NULL,
	"severity" text NOT NULL,
	"body" text NOT NULL,
	"suggested_patch" text,
	"posted_to_github" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_review_comments_side" CHECK ("review_comments"."side" in ('left', 'right')),
	CONSTRAINT "ck_review_comments_severity" CHECK ("review_comments"."severity" in ('must_fix', 'suggestion', 'nit', 'context')),
	CONSTRAINT "ck_review_comments_line" CHECK ("review_comments"."line" >= 1)
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reviews_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"pull_request_id" bigint NOT NULL,
	"head_sha" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"summary" text,
	"must_fix" integer DEFAULT 0 NOT NULL,
	"suggestions" integer DEFAULT 0 NOT NULL,
	"nits" integer DEFAULT 0 NOT NULL,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_reviews_pull_request_id_head_sha" UNIQUE("pull_request_id","head_sha"),
	CONSTRAINT "ck_reviews_status" CHECK ("reviews"."status" in ('queued', 'running', 'completed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_review_comment_id_review_comments_id_fk" FOREIGN KEY ("review_comment_id") REFERENCES "public"."review_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_code_chunk_id_code_chunks_id_fk" FOREIGN KEY ("code_chunk_id") REFERENCES "public"."code_chunks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_convention_id_conventions_id_fk" FOREIGN KEY ("convention_id") REFERENCES "public"."conventions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_indexed_file_id_indexed_files_id_fk" FOREIGN KEY ("indexed_file_id") REFERENCES "public"."indexed_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conventions" ADD CONSTRAINT "conventions_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indexed_files" ADD CONSTRAINT "indexed_files_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_comments" ADD CONSTRAINT "review_comments_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_pull_request_id_pull_requests_id_fk" FOREIGN KEY ("pull_request_id") REFERENCES "public"."pull_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_citations_review_comment_id" ON "citations" USING btree ("review_comment_id");--> statement-breakpoint
CREATE INDEX "ix_citations_code_chunk_id" ON "citations" USING btree ("code_chunk_id");--> statement-breakpoint
CREATE INDEX "ix_citations_convention_id" ON "citations" USING btree ("convention_id");--> statement-breakpoint
CREATE INDEX "ix_code_chunks_indexed_file_id" ON "code_chunks" USING btree ("indexed_file_id");--> statement-breakpoint
CREATE INDEX "ix_code_chunks_embedding_hnsw" ON "code_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "ix_conventions_repository_id" ON "conventions" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "ix_repositories_github_installation_id" ON "repositories" USING btree ("github_installation_id");--> statement-breakpoint
CREATE INDEX "ix_review_comments_review_id" ON "review_comments" USING btree ("review_id");