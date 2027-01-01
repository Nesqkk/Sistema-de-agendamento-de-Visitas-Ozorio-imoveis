CREATE TABLE IF NOT EXISTS properties (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  title TEXT NOT NULL,
  neighborhood VARCHAR(120),
  address TEXT,
  price_text VARCHAR(120),
  url TEXT,
  image_url TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  logistics_note TEXT,
  extra_transition_minutes INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  source VARCHAR(80) NOT NULL DEFAULT 'manoel-ozorio-site',
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attendants (
  id BIGSERIAL PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(60),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO attendants (slug, name, active)
VALUES ('atendimento', 'Atendimento', TRUE)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY,
  public_token UUID NOT NULL UNIQUE,
  property_id BIGINT NOT NULL REFERENCES properties(id),
  attendant_id BIGINT REFERENCES attendants(id),
  ref_slug VARCHAR(80),
  client_name VARCHAR(160) NOT NULL,
  client_email VARCHAR(255),
  client_phone VARCHAR(60),
  visit_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_minutes INTEGER NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  notes TEXT,
  slot_key VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Também atualiza instalações que já possuem a tabela. Não altera visitas existentes.
ALTER TABLE appointments ALTER COLUMN status SET DEFAULT 'pending';

-- Só substitui o índice anterior depois que o novo estiver pronto.
CREATE UNIQUE INDEX IF NOT EXISTS ux_appointment_property_reserved_slot
ON appointments(property_id, visit_date, start_time)
WHERE status IN ('pending', 'confirmed', 'scheduled', 'rescheduled');

DROP INDEX IF EXISTS ux_appointment_property_active_slot;

CREATE INDEX IF NOT EXISTS ix_appointments_date ON appointments(visit_date);
CREATE INDEX IF NOT EXISTS ix_appointments_attendant ON appointments(attendant_id, visit_date);
CREATE INDEX IF NOT EXISTS ix_properties_active ON properties(active, code);

ALTER TABLE properties ADD COLUMN IF NOT EXISTS logistics_note TEXT;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS extra_transition_minutes INTEGER NOT NULL DEFAULT 0;


-- Criação da tabela de usuários para login
CREATE TABLE IF NOT EXISTS usuarios (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  senha VARCHAR(255) NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Inserção de um usuário padrão de teste para garantir o funcionamento
INSERT INTO usuarios (email, senha) 
VALUES ('admin@ozorio.com', '123456')
ON CONFLICT (email) DO NOTHING;