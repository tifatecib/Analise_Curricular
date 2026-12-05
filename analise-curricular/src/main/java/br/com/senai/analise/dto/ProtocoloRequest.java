package br.com.senai.analise.dto;
import jakarta.validation.constraints.NotBlank;
public record ProtocoloRequest(@NotBlank String numero, @NotBlank String matrizPpc,
 String nomeAluno, String iesOrigem, String cursoOrigem, @NotBlank String dadosJson) {}
