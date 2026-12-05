package br.com.senai.analise.controller;
import br.com.senai.analise.dto.ProtocoloRequest; import br.com.senai.analise.entity.Protocolo;
import br.com.senai.analise.service.*; import jakarta.validation.Valid;
import org.springframework.http.*; import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController @RequestMapping("/api/protocolos")
public class ProtocoloController {
 private final ProtocoloService service; private final ExcelExportService excel;
 public ProtocoloController(ProtocoloService s,ExcelExportService e){service=s;excel=e;}
 @GetMapping public List<Map<String,Object>> listar(){return service.listar();}
 @GetMapping("/{numero}") public Map<String,Object> buscar(@PathVariable String numero){
  Protocolo p=service.buscar(numero); return Map.of("numero",p.getNumero(),"matrizPpc",p.getMatrizPpc(),"dadosJson",p.getDadosJson());
 }
 @PostMapping public ResponseEntity<Map<String,Object>> salvar(@Valid @RequestBody ProtocoloRequest req){
  Protocolo p=service.salvar(req); return ResponseEntity.ok(Map.of("id",p.getId(),"numero",p.getNumero(),"atualizadoEm",p.getAtualizadoEm(),"mensagem","Protocolo salvo no H2."));
 }
 @DeleteMapping("/{numero}") public ResponseEntity<Void> excluir(@PathVariable String numero){service.excluir(numero);return ResponseEntity.noContent().build();}
 @GetMapping("/{numero}/excel") public ResponseEntity<byte[]> excel(@PathVariable String numero){
  Protocolo p=service.buscar(numero); byte[] bytes=excel.exportar(p);
  return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
   .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=protocolo-"+numero+".xlsx").body(bytes);
 }
}
