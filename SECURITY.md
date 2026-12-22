# Security

Please report security problems privately with **Security → Report a vulnerability** on this repository, not in a public issue.

spillcheck opens files that may be untrusted, so these count as security problems:

- a crafted file that runs code, writes outside the temporary folder or uses unlimited memory
- personal data appearing in the output, or being left behind on disk

Only the latest release receives fixes.
