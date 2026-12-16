-- =============================================================================
-- MODULE 07: SECOND BRAIN NOTES, AI WEB CLIPPER & PGVECTOR RAG CHAT
-- (Notebooks, Notes, Note Attachments, Vector Embeddings & Similarity RPC)
-- =============================================================================

-- Ensure vector extension exists
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. NOTEBOOKS TABLE (Folders / Workspaces)
CREATE TABLE IF NOT EXISTS public.notebooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📚',
    color TEXT NOT NULL DEFAULT '#6366f1',
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notebooks_user_id ON public.notebooks(user_id);

-- 2. NOTES TABLE (Second Brain Knowledge Base, Journals, Web Clips)
CREATE TABLE IF NOT EXISTS public.notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    notebook_id UUID NULL REFERENCES public.notebooks(id) ON DELETE SET NULL,
    project_id UUID NULL REFERENCES public.projects(id) ON DELETE SET NULL,
    linked_card_id UUID NULL REFERENCES public.cards(id) ON DELETE SET NULL,
    linked_contact_id UUID NULL REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    excerpt TEXT NULL,
    note_type TEXT NOT NULL DEFAULT 'note' CHECK (note_type IN ('note', 'daily_journal', 'web_clip', 'meeting_note')),
    journal_date DATE NULL,
    source_url TEXT NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    word_count INTEGER NOT NULL DEFAULT 0,
    embedding vector(1536) NULL,
    attached_drive_file_ids TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notes_user_id ON public.notes(user_id);
CREATE INDEX IF NOT EXISTS idx_notes_notebook_id ON public.notes(notebook_id);
CREATE INDEX IF NOT EXISTS idx_notes_project_id ON public.notes(project_id);
CREATE INDEX IF NOT EXISTS idx_notes_linked_card ON public.notes(linked_card_id);
CREATE INDEX IF NOT EXISTS idx_notes_linked_contact ON public.notes(linked_contact_id);
CREATE INDEX IF NOT EXISTS idx_notes_note_type ON public.notes(note_type);
CREATE INDEX IF NOT EXISTS idx_notes_journal_date ON public.notes(journal_date);
CREATE INDEX IF NOT EXISTS idx_notes_is_pinned ON public.notes(is_pinned);
CREATE INDEX IF NOT EXISTS idx_notes_tags ON public.notes USING GIN(tags);

-- Vector Cosine Index for fast RAG search (using HNSW for high performance)
CREATE INDEX IF NOT EXISTS idx_notes_embedding_hnsw 
    ON public.notes 
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- 3. NOTE ATTACHMENTS TABLE (Google Drive & Stored Files)
CREATE TABLE IF NOT EXISTS public.note_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    drive_file_id TEXT NULL,
    file_url TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_note_attachments_note ON public.note_attachments(note_id);
CREATE INDEX IF NOT EXISTS idx_note_attachments_user ON public.note_attachments(user_id);
CREATE INDEX IF NOT EXISTS idx_note_attachments_drive ON public.note_attachments(drive_file_id);

-- 4. PGVECTOR COSINE SIMILARITY RPC FOR RAG SEARCH (Strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.match_second_brain_notes(
    query_embedding vector(1536),
    match_threshold float DEFAULT 0.60,
    match_count int DEFAULT 8,
    p_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    notebook_id uuid,
    project_id uuid,
    linked_card_id uuid,
    linked_contact_id uuid,
    title text,
    content text,
    excerpt text,
    note_type text,
    source_url text,
    tags text[],
    similarity float
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id uuid := auth.uid();
BEGIN
    -- Never allow cross-tenant reads: ignore caller-supplied p_user_id for authenticated clients
    IF v_caller_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        n.id,
        n.notebook_id,
        n.project_id,
        n.linked_card_id,
        n.linked_contact_id,
        n.title,
        n.content,
        n.excerpt,
        n.note_type,
        n.source_url,
        n.tags,
        (1 - (n.embedding <=> query_embedding))::float AS similarity
    FROM public.notes n
    WHERE 
        n.user_id = v_caller_id
        AND n.is_archived = false
        AND n.embedding IS NOT NULL
        AND (1 - (n.embedding <=> query_embedding)) >= match_threshold
    ORDER BY n.embedding <=> query_embedding ASC
    LIMIT LEAST(GREATEST(match_count, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.match_second_brain_notes(vector(1536), float, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_second_brain_notes(vector(1536), float, int, uuid) TO authenticated;

-- Keyword Search Fallback RPC (Strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.search_second_brain_notes(
    query_text text,
    match_count int DEFAULT 10,
    p_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    notebook_id uuid,
    project_id uuid,
    title text,
    content text,
    excerpt text,
    note_type text,
    source_url text,
    tags text[],
    created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id uuid := auth.uid();
BEGIN
    IF v_caller_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        n.id,
        n.notebook_id,
        n.project_id,
        n.title,
        n.content,
        n.excerpt,
        n.note_type,
        n.source_url,
        n.tags,
        n.created_at
    FROM public.notes n
    WHERE 
        n.user_id = v_caller_id
        AND n.is_archived = false
        AND (
            n.title ILIKE '%' || query_text || '%'
            OR n.content ILIKE '%' || query_text || '%'
            OR query_text = ANY(n.tags)
        )
    ORDER BY n.is_pinned DESC, n.updated_at DESC
    LIMIT LEAST(GREATEST(match_count, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.search_second_brain_notes(text, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_second_brain_notes(text, int, uuid) TO authenticated;

-- 5. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.notebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_attachments ENABLE ROW LEVEL SECURITY;

-- Notebooks RLS
CREATE POLICY "Users can manage own notebooks" ON public.notebooks
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Notes RLS
CREATE POLICY "Users can manage own notes" ON public.notes
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Note Attachments RLS (verify user owns both attachment and parent note)
CREATE POLICY "Users can manage own note attachments" ON public.note_attachments
    FOR ALL
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.notes n
            WHERE n.id = note_attachments.note_id AND n.user_id = auth.uid()
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.notes n
            WHERE n.id = note_attachments.note_id AND n.user_id = auth.uid()
        )
    );

