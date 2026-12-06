DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'conversations'
      AND policyname = 'plantcare_delete_own_conversations'
  ) THEN
    CREATE POLICY plantcare_delete_own_conversations
      ON public.conversations
      FOR DELETE
      USING (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'messages'
      AND policyname = 'plantcare_delete_own_messages'
  ) THEN
    CREATE POLICY plantcare_delete_own_messages
      ON public.messages
      FOR DELETE
      USING (
        EXISTS (
          SELECT 1
          FROM public.conversations
          WHERE conversations.id = messages.conversation_id
            AND conversations.user_id = auth.uid()
        )
      );
  END IF;
END
$$;
