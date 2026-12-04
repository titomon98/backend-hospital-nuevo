-- Recetas, evoluciones y ordenes medicas: contenido sin limite de 255 caracteres.
ALTER TABLE recetas MODIFY contenido TEXT NOT NULL;
ALTER TABLE evoluciones MODIFY contenido TEXT NOT NULL;
ALTER TABLE ordenes MODIFY contenido TEXT NOT NULL;
