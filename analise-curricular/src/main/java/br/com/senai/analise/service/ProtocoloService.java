package br.com.senai.analise.service;
import br.com.senai.analise.dto.ProtocoloRequest;
import br.com.senai.analise.entity.*;
import br.com.senai.analise.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.*;
import java.util.*;

@Service
public class ProtocoloService {
 private final ProtocoloRepository protocolos; private final AlunoRepository alunos;
 private final DisciplinaOrigemRepository disciplinas; private final ObjectMapper mapper;
 public ProtocoloService(ProtocoloRepository p, AlunoRepository a, DisciplinaOrigemRepository d, ObjectMapper m){protocolos=p;alunos=a;disciplinas=d;mapper=m;}
 @Transactional
 public Protocolo salvar(ProtocoloRequest req) {
  Protocolo p=protocolos.findByNumero(req.numero()).orElseGet(Protocolo::new);
  p.setNumero(req.numero()); p.setMatrizPpc(req.matrizPpc()); p.setNomeAluno(v(req.nomeAluno()));
  p.setIesOrigem(v(req.iesOrigem())); p.setCursoOrigem(v(req.cursoOrigem())); p.setDadosJson(req.dadosJson());
  p=protocolos.save(p);
  Aluno a=alunos.findByProtocoloId(p.getId()).orElseGet(Aluno::new);
  a.setNome(v(req.nomeAluno()).isBlank()?"Não informado":req.nomeAluno()); a.setIesOrigem(req.iesOrigem());
  a.setCursoOrigem(req.cursoOrigem()); a.setProtocolo(p); a=alunos.save(a);
  disciplinas.deleteByAlunoId(a.getId());
  try {
   JsonNode root=mapper.readTree(req.dadosJson()); JsonNode courses=root.path("studentCourses");
   if(courses.isArray()) for(JsonNode c:courses) {
    DisciplinaOrigem d=new DisciplinaOrigem(); d.setAluno(a); d.setNome(c.path("name").asText("Disciplina sem nome"));
    d.setIes(c.path("ies").asText(req.iesOrigem())); d.setCargaHoraria(c.path("ch").asInt(0));
    String grade=c.path("grade").asText(""); try{d.setNota(new java.math.BigDecimal(grade.replace(",",".")));}catch(Exception ignored){}
    d.setSituacao(c.path("status").asText("Não informada")); d.setEmenta(c.path("syllabus").asText("")); disciplinas.save(d);
   }
  } catch(Exception e){throw new IllegalArgumentException("Não foi possível interpretar as disciplinas do protocolo.",e);}
  return p;
 }
 @Transactional(readOnly=true) public List<Map<String,Object>> listar(){
  return protocolos.findAll(org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Direction.DESC,"atualizadoEm"))
   .stream().map(p->{Map<String,Object> m=new LinkedHashMap<>();m.put("id",p.getId());m.put("numero",p.getNumero());m.put("matrizPpc",p.getMatrizPpc());m.put("nomeAluno",p.getNomeAluno());m.put("atualizadoEm",p.getAtualizadoEm());return m;}).toList();
 }
 @Transactional(readOnly=true) public Protocolo buscar(String numero){return protocolos.findByNumero(numero).orElseThrow(()->new NoSuchElementException("Protocolo não encontrado."));}
 @Transactional public void excluir(String numero){protocolos.findByNumero(numero).ifPresent(protocolos::delete);}
 private String v(String s){return s==null?"":s;}
}
