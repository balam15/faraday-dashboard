# V3.3.5 report layout hotfix
Apply after V3.3.4 and WIB hotfix. Only two renderer source files are replaced.

- Technical register: six columns, variable row heights, repeated column headers for the technical register, one link per number/title pair, return links and bookmarks preserved. Very long index cells are abbreviated with an explicit marker; complete stored evidence remains in the detail section.
- Summary: executive summary unchanged in content, followed by a single flowing open-findings table. No fixed eight-row chunks, repeated action headings, column headers or disclaimers. Rows are kept together and flow through available page space. Standard page header/footer remain.
- No database migration, dependency upgrade, RBAC or runtime changes. Build the existing mutable development image tag 3.3.0.

Verification: 713 register entries from the provided report with synthetic evidence rendered locally; all 713 forward links, 713 return links and 715 outline entries verified. Register pages reduced from 26 to 21 for the supplied index. Python compilation and TSX transpilation passed. React-PDF renderer was unavailable locally; summary pagination and full build require deployment verification. No security findings were modified by this patch.
