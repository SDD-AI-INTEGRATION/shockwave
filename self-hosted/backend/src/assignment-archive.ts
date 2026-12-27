import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import type { PoolClient } from "pg";
import type { AccessibleProject } from "./access.js";
import type { Assignment } from "./pmo-models.js";
import type { User } from "./security.js";
import {manualNumber,reserveDocumentNumber} from './document-numbering.js';

const months = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export async function updateAssignmentArchive(
  client: PoolClient, user: User, project: AccessibleProject, letters: Assignment[],
  previous: Assignment[], publishId: string | undefined, logo: string,
) {
  const archived = new Map(previous.filter((letter) => letter.issued_at).map((letter) => [letter.id, letter]));
  for (const [id] of archived) {
    if (!letters.some((letter) => letter.id === id))
      throw new ConflictException("Surat terbit disimpan sebagai arsip.");
  }
  const next = letters.map<Assignment>(({ issued_at: _issued, project_snapshot: _snapshot, ...draft }) =>
    archived.get(draft.id) ?? draft,
  );
  if (!publishId) return next;
  if (user.access_group?.approve === false)
    throw new ForbiddenException("Penerbitan surat memerlukan hak persetujuan.");
  const letter = next.find((entry) => entry.id === publishId);
  if (!letter || archived.has(publishId)) throw new ConflictException("Pilih surat draf untuk diterbitkan.");
  if (![letter.pm, letter.signer, project.name, project.customer].every((value) => value.trim()))
    throw new BadRequestException("Lengkapi PM, penandatangan, proyek, dan pelanggan.");
  const register = async(number:string) => {
    if(!await reserveDocumentNumber(client,'assignment',number,letter.id))return false;
    const inserted=await client.query(
      "INSERT INTO issued_assignment_numbers(number,project_id,letter_id,logo) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
      [number, project.id, letter.id, logo],
    );
    if(!inserted.rowCount)throw new ConflictException('Nomor surat sudah digunakan.');
    return true;
  };
  const otherNumbers = new Set(next.filter((entry) => entry.id !== letter.id).map((entry) => entry.number.trim().toLowerCase()));
  if (letter.number_mode === "auto") {
    const [year, month] = letter.date.split("-").map(Number);
    for (;;) {
      const { rows: [sequence] } = await client.query<{ last_number: number }>(
        `INSERT INTO assignment_sequences(year,last_number) VALUES($1,1)
         ON CONFLICT(year) DO UPDATE SET last_number=assignment_sequences.last_number+1
         RETURNING last_number`, [year],
      );
      const number = `${String(sequence.last_number).padStart(3, "0")}/PM/PMO-SDD/${months[month - 1]}/${year}`;
      if (!otherNumbers.has(number.toLowerCase()) && await register(number)) {
        letter.number = number;
        break;
      }
    }
  } else {
    letter.number=manualNumber(letter.number);
    if(otherNumbers.has(letter.number.toLowerCase())||!await register(letter.number))
      throw new ConflictException("Nomor surat sudah digunakan.");
  }
  letter.issued_at = new Date().toISOString();
  letter.project_snapshot = { name: project.name, code: project.code, customer: project.customer };
  return next;
}
