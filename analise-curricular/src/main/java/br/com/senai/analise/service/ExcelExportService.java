package br.com.senai.analise.service;
import br.com.senai.analise.entity.Protocolo;
import com.fasterxml.jackson.databind.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import java.io.*;
import java.util.Iterator;

@Service
public class ExcelExportService {
 private final ObjectMapper mapper;
 public ExcelExportService(ObjectMapper mapper){this.mapper=mapper;}
 public byte[] exportar(Protocolo protocolo) {
  try(Workbook wb=new XSSFWorkbook(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
   JsonNode root=mapper.readTree(protocolo.getDadosJson());
   Sheet s=wb.createSheet("Dados do Protocolo");
   String[] headers={"Protocolo","Aluno","IES de Origem","Curso de Origem","Matriz PPC","Disciplina de Origem","CH","Nota","Situação","Ementa"};
   Row h=s.createRow(0); for(int i=0;i<headers.length;i++){h.createCell(i).setCellValue(headers[i]);}
   JsonNode student=root.path("student"); JsonNode courses=root.path("studentCourses");
   int row=1;
   if(courses.isArray()) for(JsonNode c:courses){
    Row r=s.createRow(row++); String[] vals={protocolo.getNumero(),student.path("name").asText(),student.path("ies").asText(),student.path("course").asText(),protocolo.getMatrizPpc(),c.path("name").asText(),c.path("ch").asText(),c.path("grade").asText(),c.path("status").asText(),c.path("syllabus").asText()};
    for(int i=0;i<vals.length;i++)r.createCell(i).setCellValue(vals[i]);
   }
   for(int i=0;i<headers.length;i++)s.autoSizeColumn(i);
   Sheet raw=wb.createSheet("JSON_Completo"); raw.createRow(0).createCell(0).setCellValue(protocolo.getDadosJson());
   wb.write(out); return out.toByteArray();
  }catch(Exception e){throw new IllegalStateException("Falha ao gerar Excel.",e);}
 }
}
