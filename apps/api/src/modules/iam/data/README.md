# Common passwords

`common-passwords.json` is the list a new password is checked against (docs/09-security.md §2.2, SRS FR-AUTH-020).

|          |                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source   | The SecLists project, file `Passwords/Common-Credentials/10k-most-common.txt` (https://github.com/danielmiessler/SecLists)                                   |
| Licence  | MIT, © Daniel Miessler                                                                                                                                       |
| Taken on | 2026-12-02                                                                                                                                                   |
| Changes  | None to the entries. The file was turned into a JSON list, one entry for each line, so that the type check, the tests and the build all read it the same way |

It holds well-known leaked passwords and nothing else: no login names, no personal data. To update it, replace the file from the same source and run the tests in `services/common-passwords.test.ts`.
