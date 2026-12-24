# Contact lookup row lock

## Intent

Lock an existing contact row when `findOrCreateContact()` finds it after an insert conflict, preventing concurrent transactions from changing that row while this transaction links it.

## Approaches

- Add `.for("update")` to the fallback contact lookup (chosen; minimal and matches the requested behavior).
- Add broader locking or retry logic (out of scope for this targeted change).

## Design

Add `.for("update")` to the existing transactional select after `.limit(2)`. Keep the lookup conditions, conflict handling, and error behavior unchanged. Validate with the API's existing targeted tests or type check.
