-- Fecha y hora real del examen indicada por Gerencia al ingresarlo tarde (define precio normal/extraordinario).
ALTER TABLE examenes_realizados ADD COLUMN fecha_realizacion DATETIME NULL;
