package br.com.senai.analise.entity;
import jakarta.persistence.*;


@Entity @Table(name="alunos")
public class Aluno {
	
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id;
 @Column(nullable=false)
 private String nome;
 
 private String iesOrigem;
 
 private String cursoOrigem;
 
 @OneToOne(fetch=FetchType.LAZY) @JoinColumn(name="protocolo_id", unique=true)
 private Protocolo protocolo;
 
 public Long getId(){
	 return id;
 }
 
 public String getNome(){
	 return nome;
 }
 
 public void setNome(String v){
	 nome=v;
 }
 
 public String getIesOrigem(){
	 return iesOrigem;
 }
 
 public void setIesOrigem(String v){
	 iesOrigem=v;
 }
 
 public String getCursoOrigem(){
	 return cursoOrigem;
 }
 
 public void setCursoOrigem(String v){
	 cursoOrigem=v;
 }
 
 public Protocolo getProtocolo(){
	 return protocolo;
 }
 
 public void setProtocolo(Protocolo v){
	 protocolo=v;
 }
 
}
