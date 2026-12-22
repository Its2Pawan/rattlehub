# RattleHub Package Checksum

Each package in `index.json` carries a `sha256` field: a deterministic
checksum of the package folder in the
[rattle-libraries](https://github.com/Its2Pawan/rattle-libraries) repo
(the folder named by the package's `path` field).

## Method

1. Walk the package folder recursively and collect every regular file.
   Directories named `.git`, `node_modules`, or `__pycache__` are
   excluded at any depth. Symlinks are ignored.
2. For each file, compute the SHA-256 of its raw bytes.
3. Build one line per file:

   ```
   <relative/path>\0<file-sha256-hex>\n
   ```

   The relative path is relative to the package folder and always uses
   forward slashes. `\0` is a single NUL byte; the separator keeps paths
   and hashes unambiguous.
4. Sort the lines by relative path (plain string order).
5. The package checksum is the SHA-256 of the concatenated lines,
   encoded as UTF-8, printed as 64 lowercase hex characters.

File modification times, permissions, and filesystem traversal order do
not affect the result: the same file tree with the same contents always
produces the same checksum. An empty folder hashes the empty string.

## Verify

Zero dependencies, Node.js only:

```sh
node scripts/hash-package.js <package-folder>
# prints one 64-char hex string
```

Compare the output with the package's `sha256` value in `index.json`.
If they differ, the folder contents have changed since the index was
generated — regenerate the index entry before publishing.
