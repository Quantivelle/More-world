# Chat instructions and file inputs

The browser chat uses a basic helpful-assistant prompt with project and applicable memory context. Uploaded documents are extracted locally and included in the user message as labelled text. No agentic file actions, retrieval, map/reduce, or browser web tool calls are provided. Automatic title and memory reflection are paused; manual memory management and generation remain available. The simplified prompt does not advertise document-output, task, or artifact tool contracts; existing stored artifacts and downloads are not removed.

See `FILE-EXTRACTION.md` for extraction and context limits, and `client-providers.md` for provider, privacy and history behavior. The Node server retains separate legacy endpoints; browser provider keys are not sent to it.
