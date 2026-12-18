# Coding standards

Use strict TypeScript, named domain modules, DTO validation at transport boundaries, and explicit error codes. Avoid imports across service implementations or databases. Use one feature directory per frontend domain. Use the common package for request context, errors, pagination and constants, and keep domain logic local. Keep generated output machine-owned and regenerate via root commands. Never commit secrets. SQL modifications must be new domain-owned migrations with explicit constraints and deletion policy. Review schema and contract compatibility before merging.
